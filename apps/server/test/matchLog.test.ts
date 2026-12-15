// M7-21: D1 판 기록. 로컬 D1(마이그레이션 적용, test/applyMigrations.ts)에 실제로 써서 행을 확인한다
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { describe, expect, it, vi } from "vitest";
import { matchExcluded, matches, matchPlayers, matchRounds } from "../db/schema";
import {
  createMatchLog,
  MATCH_LOG_RETENTION_MS,
  purgeOldMatches,
  type MatchLog,
} from "../matchLog";

const db = drizzle(env.DB);
const DAY = 24 * 60 * 60 * 1000;
let seq = 0;
/** 테스트마다 다른 판 ID (D1은 테스트 파일 안에서 공유된다) */
const newId = () => `20261203000000-t${String(++seq).padStart(5, "0")}`;

/** 쓰기는 기다리지 않으므로, 넘긴 약속을 모아 두었다가 기다린다 */
function logFor(roomId = "room-1") {
  const pending: Promise<void>[] = [];
  const log = createMatchLog(
    env.DB,
    () => roomId,
    (p) => pending.push(p),
  );
  return { log, settle: () => Promise.all(pending) };
}

function start(log: MatchLog, matchId: string, startedAt = Date.now()) {
  log.start({
    matchId,
    roomCode: "K7QM",
    startedAt,
    hostRef: "g_alice",
    roundCount: 2,
    difficulty: "normal",
    players: [
      {
        ref: "g_alice",
        nickname: "앨리스",
        client: { device: "mobile", inApp: "kakaotalk", country: "KR", colo: "ICN" },
      },
      {
        ref: "g_bob",
        nickname: "밥",
        client: { device: "pc", inApp: "", country: "XX", colo: "" },
      },
    ],
    excluded: ["maze", "flags"],
  });
}

const playersOf = (matchId: string) =>
  db
    .select()
    .from(matchPlayers)
    .where(eq(matchPlayers.matchId, matchId))
    .orderBy(matchPlayers.playerRef);

describe("createMatchLog", () => {
  it("시작 → 라운드 → 도중 이탈 → 최종 결과: 표마다 행과 값", async () => {
    const { log, settle } = logFor();
    const id = newId();
    start(log, id, 1000);
    log.round({
      matchId: id,
      roundNo: 1,
      gameId: "gugudan",
      gameVersion: 3,
      source: "pick",
      difficulty: "normal",
    });
    log.roundResult({ matchId: id, roundNo: 1, playerCount: 2 });
    log.round({
      matchId: id,
      roundNo: 2,
      gameId: "color-trap",
      gameVersion: 1,
      source: "random",
      difficulty: "hard",
    });
    log.playerLeft({ matchId: id, playerRef: "g_bob", at: 5000, reason: "grace" });
    log.roundResult({ matchId: id, roundNo: 2, playerCount: 1 });
    log.finish({ matchId: id, at: 9000, players: [{ ref: "g_alice", rank: 1, score: 3 }] });
    await settle();

    expect(await db.select().from(matches).where(eq(matches.id, id))).toEqual([
      {
        id,
        roomId: "room-1",
        roomCode: "K7QM",
        startedAt: 1000,
        endedAt: 9000,
        status: "finished",
        hostRef: "g_alice",
        playerCount: 2,
        roundCount: 2,
        difficulty: "normal",
      },
    ]);
    expect(await playersOf(id)).toEqual([
      {
        matchId: id,
        playerRef: "g_alice",
        playerKind: "guest",
        nickname: "앨리스",
        device: "mobile",
        inApp: "kakaotalk",
        country: "KR",
        isHost: true,
        leftAt: 9000,
        endReason: "finished",
        finalRank: 1,
        score: 3,
      },
      {
        matchId: id,
        playerRef: "g_bob",
        playerKind: "guest",
        nickname: "밥",
        device: "pc",
        inApp: "",
        country: "XX",
        isHost: false,
        leftAt: 5000,
        endReason: "grace",
        finalRank: null,
        score: null,
      },
    ]);
    expect(
      await db
        .select()
        .from(matchRounds)
        .where(eq(matchRounds.matchId, id))
        .orderBy(matchRounds.roundNo),
    ).toEqual([
      {
        matchId: id,
        roundNo: 1,
        gameId: "gugudan",
        gameVersion: 3,
        source: "pick",
        difficulty: "normal",
        playerCount: 2,
      },
      {
        matchId: id,
        roundNo: 2,
        gameId: "color-trap",
        gameVersion: 1,
        source: "random",
        difficulty: "hard",
        playerCount: 1,
      },
    ]);
    expect(
      (await db.select().from(matchExcluded).where(eq(matchExcluded.matchId, id)))
        .map((r) => r.gameId)
        .sort(),
    ).toEqual(["flags", "maze"]);
  });

  it("최종 결과는 이미 빠진 사람을 덮어쓰지 않는다", async () => {
    const { log, settle } = logFor();
    const id = newId();
    start(log, id);
    log.playerLeft({ matchId: id, playerRef: "g_bob", at: 5000, reason: "kick" });
    // 같은 사람이 finish 목록에 있어도(경계 상황) 빠진 기록이 남는다
    log.finish({
      matchId: id,
      at: 9000,
      players: [
        { ref: "g_alice", rank: 1, score: 1 },
        { ref: "g_bob", rank: 2, score: 0 },
      ],
    });
    await settle();
    expect((await playersOf(id)).map((p) => [p.playerRef, p.endReason, p.leftAt])).toEqual([
      ["g_alice", "finished", 9000],
      ["g_bob", "kick", 5000],
    ]);
  });

  it("경기 중 모두 나가면 abandoned, 끝난 판은 그대로 finished", async () => {
    const { log, settle } = logFor();
    const playing = newId();
    const finished = newId();
    start(log, playing);
    start(log, finished);
    log.finish({ matchId: finished, at: 9000, players: [] });
    log.abandon({ matchId: playing, at: 7000 });
    log.abandon({ matchId: finished, at: 7000 });
    await settle();
    const row = async (id: string) => {
      const [m] = await db.select().from(matches).where(eq(matches.id, id));
      return [m?.status, m?.endedAt];
    };
    expect(await row(playing)).toEqual(["abandoned", 7000]);
    expect(await row(finished)).toEqual(["finished", 9000]);
  });

  it("판 ID가 빈 값(M7-20 전에 시작한 경기)이면 쓰지 않는다", async () => {
    const { log, settle } = logFor();
    const before = (await db.select().from(matches)).length;
    start(log, "");
    log.finish({ matchId: "", at: 1, players: [] });
    await settle();
    expect((await db.select().from(matches)).length).toBe(before);
  });

  it("쓰기가 실패해도 던지지 않고, 다음 쓰기는 이어서 간다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { log, settle } = logFor();
    const id = newId();
    start(log, id);
    start(log, id); // 같은 판 ID를 다시 넣으면 PK 충돌로 실패한다
    log.finish({ matchId: id, at: 9000, players: [{ ref: "g_alice", rank: 1, score: 1 }] });
    await expect(settle()).resolves.toBeDefined();
    expect(error).toHaveBeenCalledWith("matchLog failed", "start", id, expect.any(String));
    // 로그에 닉네임을 남기지 않는다
    expect(JSON.stringify(error.mock.calls)).not.toContain("앨리스");
    expect((await db.select().from(matches).where(eq(matches.id, id)))[0]?.status).toBe("finished");
    error.mockRestore();
  });

  it("D1 바인딩이 없으면 아무것도 하지 않는다", () => {
    const log = createMatchLog(undefined, () => "room-1");
    expect(() => start(log, newId())).not.toThrow();
  });
});

describe("purgeOldMatches", () => {
  it("90일이 지난 판과 하위 행만 지운다 (경계: 정확히 90일 전은 남긴다)", async () => {
    const { log, settle } = logFor();
    const now = Date.UTC(2026, 11, 3);
    const old = newId();
    const edge = newId();
    const recent = newId();
    start(log, old, now - MATCH_LOG_RETENTION_MS - 1);
    start(log, edge, now - MATCH_LOG_RETENTION_MS);
    start(log, recent, now - DAY);
    log.round({
      matchId: old,
      roundNo: 1,
      gameId: "gugudan",
      gameVersion: 1,
      source: "pick",
      difficulty: "normal",
    });
    await settle();

    expect(await purgeOldMatches(env.DB, now, 1)).toBeGreaterThanOrEqual(1);
    const ids = (await db.select({ id: matches.id }).from(matches)).map((m) => m.id);
    expect(ids).not.toContain(old);
    expect(ids).toEqual(expect.arrayContaining([edge, recent]));
    expect(await playersOf(old)).toEqual([]);
    expect(await db.select().from(matchRounds).where(eq(matchRounds.matchId, old))).toEqual([]);
    expect(await db.select().from(matchExcluded).where(eq(matchExcluded.matchId, old))).toEqual([]);
    expect(await playersOf(recent)).toHaveLength(2);
  });
});
