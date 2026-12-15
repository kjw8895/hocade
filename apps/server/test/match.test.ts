// M3-1: 경기 상태 머신 countdown → playing → roundResult → final → lobby, endsAt 기반 예약 (DO alarm)
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { games } from "@hocade/games";
import {
  difficultyFor,
  gameGroup,
  RANDOM_GAME,
  ROUND_RESULT_MS,
  roundResultMs,
  selectableGames,
  STAGE_READY_MS,
} from "@hocade/shared";
import { env } from "cloudflare:workers";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { matchExcluded, matches, matchPlayers, matchRounds } from "../db/schema";
import { describe, expect, it, vi } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import { DEFAULT_SETTINGS } from "../room/lobby";
import { COUNTDOWN_MS, FINAL_MS, newMatchId, runners } from "../room/match";
import { guest, join, newRoom, roomStub, spyMatchLog, spyMetrics, type Client } from "./ws";

/** 방에 나오는 게임 (modes에 room). 내린 게임(modes: [])은 로비 설정에 쓸 수 없다 */
const ROOM_GAME_IDS = Object.keys(selectableGames(games));

const ALICE = guest("g_alice", "앨리스");
const BOB = guest("g_bob", "밥");
const CAROL = guest("g_carol", "캐럴");
/** 기본으로 지정하는 게임: 아무도 답하지 않으면 둘 다 0점·공동 1위로 끝난다 */
const GUGUDAN = games.gugudan.manifest;
/** 라운드 상태를 메모리에만 두는 게임 (각자 진행형, SPEC Q53) — DO 재시작 테스트용 */
const STAIRS = games["patience-stairs"].manifest;
/** 카운트다운 길이: 실시간 게임은 설명 5초 뒤에 게임 화면 3·2·1이 붙어 8초다 (SPEC M5-37, room/match.ts countdownMs) */
const countdownOf = (id: string) =>
  COUNTDOWN_MS +
  (gameGroup(games[id as keyof typeof games]?.manifest) === "live" ? STAGE_READY_MS : 0);

type Row = { at: number; kind: string; data: string };

const entry = (playerId: string, rank: number) => ({ playerId, rank, value: 0 });

/** 경기 예약. 입장마다 걸리는 연결 점검(connectionCheck, grace.test.ts)은 빼고 본다 */
function events(roomId: string): Promise<Row[]> {
  return runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
    state.storage.sql
      .exec<Row>(
        "SELECT at, kind, data FROM room_events WHERE kind != 'connectionCheck' ORDER BY id",
      )
      .toArray(),
  );
}

/** 예약된 페이즈 마감 하나를 확인한다 */
async function expectPhaseEvent(roomId: string, at: number, phase: string, round: number) {
  expect(await events(roomId)).toEqual([
    { at, kind: "phaseEnd", data: JSON.stringify({ phase, round }) },
  ]);
}

/** 마감 시각이 지난 것처럼 예약 시각을 당기고 alarm을 실행한다 (실제 alarm은 수 초 뒤라 저절로 울리지 않는다) */
async function elapse(roomId: string) {
  const stub = roomStub(roomId);
  await runInDurableObject(stub, (_room: GameRoom, state) => {
    state.storage.sql.exec("UPDATE room_events SET at = ?", Date.now() - 1);
  });
  await runDurableObjectAlarm(stub);
}

/**
 * 방을 만들고 앨리스(방장)·밥을 들여보낸 뒤 받은 메시지를 모두 읽어 둔다. rounds를 주면 설정도 바꾼다.
 * excluded는 무작위에서 뺄 게임, agents는 앨리스·밥 접속의 User-Agent (판 기록 기기, SPEC M7-21),
 * countries는 앨리스·밥 접속의 request.cf.country (판 기록 나라, SPEC M7-22), colos는 request.cf.colo (이용 통계 엣지, SPEC M7-25)
 */
async function roomWithAliceAndBob(
  rounds?: string[],
  {
    excluded = [],
    agents = [],
    countries = [],
    colos = [],
  }: {
    excluded?: string[];
    agents?: (string | undefined)[];
    countries?: (string | undefined)[];
    colos?: (string | undefined)[];
  } = {},
) {
  const room = await newRoom();
  const alice = await join(room.code, room.roomId, ALICE, agents[0], countries[0], colos[0]);
  await alice.next();
  const bob = await join(room.code, room.roomId, BOB, agents[1], countries[1], colos[1]);
  await bob.next();
  await alice.next();
  if (rounds) {
    alice.send({ t: "settings", settings: { ...DEFAULT_SETTINGS, rounds, excluded } });
    await alice.next();
    await bob.next();
  }
  return { ...room, alice, bob };
}

/**
 * 한 무대형 라운드의 틱 스냅샷(snap)을 지나치고 다음 방 메시지를 읽는다.
 * 스냅샷은 틱마다 오므로 페이즈 메시지 사이에 몇 개가 끼는지 정해져 있지 않다 (M4-1)
 */
async function nextRoomMsg(c: Client) {
  for (;;) {
    const msg = await c.next();
    if (msg.t !== "snap") return msg;
  }
}

/** 모두가 같은 메시지를 받았는지 보고 그 메시지를 돌려준다 */
async function everyone(clients: Client[]) {
  const got = await Promise.all(clients.map((c) => nextRoomMsg(c)));
  for (const msg of got) expect(msg).toEqual(got[0]);
  return got[0]!;
}

/** 페이즈 patch를 받고 endsAt이 지금 + ms 근처인지 확인한다 */
async function expectPhase(clients: Client[], phase: string, ms: number) {
  const before = Date.now();
  const msg = await everyone(clients);
  expect(msg).toMatchObject({ t: "state", patch: { phase } });
  const endsAt = (msg.patch as { endsAt: number }).endsAt;
  expect(endsAt).toBeGreaterThan(before + ms - 1000);
  expect(endsAt).toBeLessThanOrEqual(Date.now() + ms);
  return endsAt;
}

/**
 * 라운드 하나를 끝까지 진행하며 메시지·예약을 확인한다 (카운트다운 → 플레이 → 결과).
 * 어느 게임이 나올지는 등록된 게임 수에 따라 달라지므로, 기대하는 게임을 받아서 확인한다
 */
async function playRound(
  roomId: string,
  clients: Client[],
  round: number,
  game = GUGUDAN as { id: string; version: number; durationSec: number },
  /**
   * 라운드 결과. 기본값은 앨리스·밥이 구구단에 아무것도 답하지 않고 끝났을 때다 —
   * 둘 다 0점이라 공동 1위다 (점수형 공통 규칙, 동점은 같은 순위)
   */
  expected: { ranking: unknown[]; scores: Record<string, number> } = {
    ranking: [
      expect.objectContaining({ playerId: "g_alice", rank: 1 }),
      expect.objectContaining({ playerId: "g_bob", rank: 1 }),
    ],
    scores: { g_alice: 1, g_bob: 1 },
  },
) {
  const playMs = game.durationSec * 1000;
  const announce = await everyone(clients);
  expect(announce).toMatchObject({
    t: "round",
    round,
    gameId: game.id,
    gameVersion: game.version,
    difficulty: "normal",
  });
  expect(Number.isInteger(announce.seed)).toBe(true);
  const countdownEnds = await expectPhase(clients, "countdown", countdownOf(game.id));
  // 플레이 종료 시각은 카운트다운 마감 + 제한시간으로 미리 알린다
  expect(announce.endsAt).toBe(countdownEnds + playMs);
  await expectPhaseEvent(roomId, countdownEnds, "countdown", round);

  await elapse(roomId);
  expect(await everyone(clients)).toEqual({
    t: "state",
    patch: { phase: "playing", endsAt: countdownEnds + playMs },
  });
  await expectPhaseEvent(roomId, countdownEnds + playMs, "playing", round);

  await elapse(roomId);
  expect(await everyone(clients)).toEqual({ t: "result", ...expected });
  const resultEnds = await expectPhase(clients, "roundResult", ROUND_RESULT_MS);
  await expectPhaseEvent(roomId, resultEnds, "roundResult", round);
}

describe("경기 진행", () => {
  it("3라운드 전체: 시작 → (카운트다운 → 플레이 → 라운드 결과) × 3 → 최종 결과 → 다시하기로 로비", async () => {
    // 게임을 지정해 둔다: 무작위로 두면 등록된 게임이 늘 때마다 어느 게임이 나올지 달라진다
    const rounds = ["gugudan", "gugudan", "gugudan"];
    const { roomId, alice, bob } = await roomWithAliceAndBob(rounds);
    const clients = [alice, bob];
    alice.send({ t: "start" });
    for (const round of [1, 2, 3]) {
      await playRound(roomId, clients, round);
      await elapse(roomId);
    }
    // 마지막 라운드 결과 뒤에는 다음 카운트다운 대신 최종 결과
    expect(await everyone(clients)).toEqual({
      t: "result",
      ranking: [
        { playerId: "g_alice", rank: 1, value: 3 },
        { playerId: "g_bob", rank: 1, value: 3 },
      ],
      scores: { g_alice: 3, g_bob: 3 },
    });
    const finalEnds = await expectPhase(clients, "final", FINAL_MS);
    await expectPhaseEvent(roomId, finalEnds, "final", 3);

    alice.send({ t: "rematch" });
    expect(await everyone(clients)).toEqual({
      t: "state",
      patch: { phase: "lobby", endsAt: null },
    });
    expect(await events(roomId)).toEqual([]);
    const saved = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get<{ phase: string; endsAt: unknown; match: unknown }>("state"),
    );
    expect(saved).toMatchObject({ phase: "lobby", endsAt: null, match: null });

    // 로비로 돌아오면 다시 시작할 수 있다
    alice.send({ t: "start" });
    expect(await everyone(clients)).toMatchObject({ t: "round", round: 1 });
  });

  it("라운드 수 설정을 따른다: 1라운드면 첫 결과 뒤 바로 최종 결과", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    await playRound(roomId, [alice, bob], 1);
    await elapse(roomId);
    // 공동 1위 라운드가 하나뿐이라 최종도 공동 1위, 총점은 1점씩 (Q45)
    expect(await everyone([alice, bob])).toEqual({
      t: "result",
      ranking: [
        { playerId: "g_alice", rank: 1, value: 1 },
        { playerId: "g_bob", rank: 1, value: 1 },
      ],
      scores: { g_alice: 1, g_bob: 1 },
    });
    await expectPhase([alice, bob], "final", FINAL_MS);
  });

  it("이용 통계: 경기 시작·라운드 완료·최종 결과를 한 줄씩 남긴다 (SPEC M7-2). 시작에는 엣지 종류 (M7-25)", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob(["gugudan", "gugudan"], {
      colos: ["LAX", "HKG"],
    });
    const metric = await spyMetrics(roomId);
    alice.send({ t: "start" });
    for (const round of [1, 2]) {
      await playRound(roomId, [alice, bob], round);
      await elapse(roomId);
    }
    await everyone([alice, bob]);
    await expectPhase([alice, bob], "final", FINAL_MS);
    const calls = metric.mock.calls.map(([m]) => m);
    // 한 경기의 사건은 같은 판 ID (SPEC M7-20)
    const matchId = (calls[0] as { matchId: string }).matchId;
    expect(matchId).toMatch(/^\d{14}-[\w-]{6}$/);
    expect(calls).toEqual([
      { event: "match_start", players: 2, rounds: 2, matchId, colos: "HKG,LAX" },
      ...[1, 2].map((round) => ({
        event: "round_end",
        gameId: "gugudan",
        difficulty: difficultyFor(games.gugudan, DEFAULT_SETTINGS.difficulty),
        players: 2,
        round,
        matchId, // 다음 라운드도 같은 판 ID를 이어받는다
      })),
      { event: "match_end", players: 2, rounds: 2, matchId },
    ]);
    // 다시하기 뒤 새 경기는 새 판 ID
    alice.send({ t: "rematch" });
    await everyone([alice, bob]);
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    const next = metric.mock.calls.at(-1)![0] as { event: string; matchId: string };
    expect(next.event).toBe("match_start");
    expect(next.matchId).toMatch(/^\d{14}-[\w-]{6}$/);
    expect(next.matchId).not.toBe(matchId);
  });

  it("D1 판 기록: 2라운드 완주 → 판·참가자·라운드 행 (SPEC M7-21·M7-22)", async () => {
    const IPHONE_KAKAO =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0";
    const { roomId, code, alice, bob } = await roomWithAliceAndBob(["gugudan", "gugudan"], {
      excluded: ["maze"],
      agents: [IPHONE_KAKAO],
      countries: ["KR"],
    });
    const metric = await spyMetrics(roomId);
    alice.send({ t: "start" });
    for (const round of [1, 2]) {
      await playRound(roomId, [alice, bob], round);
      await elapse(roomId);
    }
    await everyone([alice, bob]);
    await expectPhase([alice, bob], "final", FINAL_MS);
    const matchId = (metric.mock.calls[0]![0] as { matchId: string }).matchId;
    const db = drizzle(env.DB);
    // 기록은 기다리지 않고 순서대로 가므로 마지막(finish)이 반영될 때까지 본다
    await vi.waitFor(async () => {
      const [row] = await db.select().from(matches).where(eq(matches.id, matchId));
      expect(row?.status).toBe("finished");
    });
    const [row] = await db.select().from(matches).where(eq(matches.id, matchId));
    expect(row).toEqual({
      id: matchId,
      roomId,
      roomCode: code,
      startedAt: expect.any(Number),
      endedAt: expect.any(Number),
      status: "finished",
      hostRef: "g_alice",
      playerCount: 2,
      roundCount: 2,
      difficulty: DEFAULT_SETTINGS.difficulty,
    });
    expect(row!.endedAt!).toBeGreaterThanOrEqual(row!.startedAt);
    const players = await db
      .select()
      .from(matchPlayers)
      .where(eq(matchPlayers.matchId, matchId))
      .orderBy(matchPlayers.playerRef);
    expect(players).toEqual([
      expect.objectContaining({
        playerRef: "g_alice",
        nickname: "앨리스",
        device: "mobile",
        inApp: "kakaotalk",
        country: "KR",
        isHost: true,
        endReason: "finished",
        leftAt: row!.endedAt,
        finalRank: 1,
        score: 2,
      }),
      // User-Agent·request.cf 없는 연결은 unknown·XX
      expect.objectContaining({
        playerRef: "g_bob",
        nickname: "밥",
        device: "unknown",
        inApp: "",
        country: "XX",
        isHost: false,
        endReason: "finished",
        finalRank: 1,
        score: 2,
      }),
    ]);
    expect(
      await db
        .select()
        .from(matchRounds)
        .where(eq(matchRounds.matchId, matchId))
        .orderBy(matchRounds.roundNo),
    ).toEqual(
      [1, 2].map((roundNo) => ({
        matchId,
        roundNo,
        gameId: "gugudan",
        gameVersion: GUGUDAN.version,
        source: "pick",
        difficulty: difficultyFor(games.gugudan, DEFAULT_SETTINGS.difficulty),
        playerCount: 2,
      })),
    );
    // 모든 라운드를 직접 지정했으므로 뺀 게임은 남기지 않는다
    expect(await db.select().from(matchExcluded).where(eq(matchExcluded.matchId, matchId))).toEqual(
      [],
    );
  });

  it("D1 판 기록: 무작위 라운드가 있으면 뺀 게임과 random 라운드를 남긴다 (SPEC M7-21)", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob([RANDOM_GAME], {
      excluded: ["maze"],
    });
    const metric = await spyMetrics(roomId);
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    const matchId = (metric.mock.calls[0]![0] as { matchId: string }).matchId;
    const db = drizzle(env.DB);
    await vi.waitFor(async () => {
      expect(await db.select().from(matchRounds).where(eq(matchRounds.matchId, matchId))).toEqual([
        expect.objectContaining({ roundNo: 1, gameId: announce.gameId, source: "random" }),
      ]);
    });
    expect(await db.select().from(matchExcluded).where(eq(matchExcluded.matchId, matchId))).toEqual(
      [{ matchId, gameId: "maze" }],
    );
  });

  it("판 ID: 시작 시각(UTC yyyyMMddHHmmss) + 무작위 6자 (SPEC M7-20)", () => {
    const at = Date.UTC(2026, 11, 2, 4, 57, 1);
    const id = newMatchId(at);
    expect(id).toMatch(/^20261202045701-[A-Za-z0-9_-]{6}$/);
    expect(newMatchId(at)).not.toBe(id);
  });

  it("최종 결과에서 다시하기가 없으면 30초 뒤 로비로 돌아간다 (Q43)", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    await playRound(roomId, [alice, bob], 1);
    await elapse(roomId);
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId);
    expect(await everyone([alice, bob])).toEqual({
      t: "state",
      patch: { phase: "lobby", endsAt: null },
    });
    expect(await events(roomId)).toEqual([]);
  });

  it("경기 중 재접속한 사람의 welcome에 지금 페이즈와 마감 시각이 담긴다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    const countdownEnds = await expectPhase(
      [alice, bob],
      "countdown",
      countdownOf((announce as { gameId: string }).gameId),
    );
    // 같은 참가자가 다시 붙으면 새 연결이 자리를 차지한다 (SPEC Q38)
    const back = await join(code, roomId, BOB);
    expect(await back.next()).toMatchObject({
      t: "welcome",
      state: { phase: "countdown", endsAt: countdownEnds },
    });
  });
});

// M3-8: 경기 중(첫 카운트다운 ~ 최종 결과) 새로 온 사람은 자리를 받지 않고 기다린다 (SPEC Q7).
// 이탈은 따로 처리하지 않는다 (SPEC Q19) — 입력 없는 참가자와 같고, 유예 만료는 grace.test.ts가 본다
describe("경기 중 입장", () => {
  const CAROL = guest("g_carol", "캐럴");

  /** 앨리스·밥이 있는 방을 경기(카운트다운)에 들여보낸다 */
  async function started() {
    const room = await roomWithAliceAndBob(["gugudan", "gugudan"]);
    room.alice.send({ t: "start" });
    await everyone([room.alice, room.bob]);
    await expectPhase([room.alice, room.bob], "countdown", countdownOf("gugudan"));
    return room;
  }

  it("경기 중 새로 오면 waiting을 받고 자리는 늘지 않는다", async () => {
    const { code, roomId, alice } = await started();
    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toEqual({ t: "waiting", reason: "matchInProgress" });

    const seats = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get<{ players: unknown[] }>("state"),
    );
    expect(seats!.players).toHaveLength(2);
    // 기다리는 사람이 생긴 것은 다른 사람에게 알리지 않는다
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" });
  });

  it("대기자에게는 경기 내용(round·result·페이즈)이 가지 않는다", async () => {
    const { code, roomId, alice, bob } = await started();
    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toEqual({ t: "waiting", reason: "matchInProgress" });

    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);

    expect(carol.received).toEqual([{ t: "waiting", reason: "matchInProgress" }]);
  });

  it("경기가 끝나 로비로 돌아오면 기다리던 사람이 자동으로 들어온다", async () => {
    const { code, roomId, alice, bob } = await started();
    const carol = await join(code, roomId, CAROL);
    await carol.next();

    alice.send({ t: "rematch" }); // 최종 결과가 아니라 카운트다운이라 무시된다
    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // 2라운드 카운트다운
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // final
    await everyone([alice, bob]);
    await everyone([alice, bob]);

    alice.send({ t: "rematch" });
    expect(await everyone([alice, bob])).toEqual({
      t: "state",
      patch: { phase: "lobby", endsAt: null },
    });

    // 캐럴이 자리를 받고, 기존 참가자들은 늘어난 목록을 본다
    expect(await carol.next()).toMatchObject({
      t: "welcome",
      you: CAROL.playerId,
      state: { phase: "lobby", endsAt: null },
    });
    const patch = await everyone([alice, bob]);
    expect((patch.patch as { players: { id: string }[] }).players.map((p) => p.id)).toEqual([
      ALICE.playerId,
      BOB.playerId,
      CAROL.playerId,
    ]);
  });

  it("D1 판 기록: 기다리다 들어온 사람도 다음 판에 접속 기기·나라가 남는다 (SPEC M7-21·M7-22)", async () => {
    const ANDROID_PHONE =
      "Mozilla/5.0 (Linux; Android 15; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));
    const carol = await join(code, roomId, CAROL, ANDROID_PHONE, "TW");
    expect(await carol.next()).toEqual({ t: "waiting", reason: "matchInProgress" });

    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // final
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    alice.send({ t: "rematch" });
    await everyone([alice, bob]);
    expect(await carol.next()).toMatchObject({ t: "welcome", you: CAROL.playerId });
    await everyone([alice, bob]);

    const log = await spyMatchLog(roomId);
    alice.send({ t: "start" });
    await vi.waitFor(() => expect(log.start).toHaveBeenCalledTimes(1));
    expect(log.start.mock.calls[0]![0].players).toEqual([
      {
        ref: ALICE.playerId,
        nickname: "앨리스",
        client: { device: "unknown", inApp: "", country: "XX", colo: "" },
      },
      {
        ref: BOB.playerId,
        nickname: "밥",
        client: { device: "unknown", inApp: "", country: "XX", colo: "" },
      },
      {
        ref: CAROL.playerId,
        nickname: "캐럴",
        client: { device: "mobile", inApp: "", country: "TW", colo: "" },
      },
    ]);
  });

  it("기다리는 동안 정원이 차 있으면 로비로 돌아올 때 roomFull로 거부된다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({
      t: "settings",
      settings: { ...DEFAULT_SETTINGS, rounds: ["gugudan"], capacity: 2 },
    });
    await everyone([alice, bob]);
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));

    const carol = await join(code, roomId, CAROL);
    expect(await carol.next()).toEqual({ t: "waiting", reason: "matchInProgress" });

    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // final
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    alice.send({ t: "rematch" });
    await everyone([alice, bob]);

    expect(await carol.next()).toEqual({ t: "error", code: "roomFull" });
    expect(await carol.closed()).toMatchObject({ code: expect.any(Number) });
  });
});

// M3-12: 경기 중 재접속하면 welcome만으로는 지금 라운드를 알 수 없어 round를 다시 보낸다 (결과 중이면 result도, M5-62)
describe("재접속한 참가자에게 round 다시 보내기", () => {
  it("카운트다운 중 재접속하면 같은 round·seed·endsAt을 받는다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));

    const back = await join(code, roomId, BOB);
    expect(await back.next()).toMatchObject({ t: "welcome", state: { phase: "countdown" } });
    expect(await back.next()).toEqual(announce);
  });

  it("플레이 중 재접속해도 같은 round 메시지를 받는다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));
    await elapse(roomId);
    await everyone([alice, bob]);

    const back = await join(code, roomId, BOB);
    expect(await back.next()).toMatchObject({ t: "welcome", state: { phase: "playing" } });
    expect(await back.next()).toEqual(announce);
  });

  // M5-62: 결과(·공개) 중 재접속하면 빈 화면 대신 그 라운드를 이어 본다
  it("라운드 결과 중 재접속하면 round에 이어 그 라운드 result를 받는다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));
    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    const result = await everyone([alice, bob]);
    await everyone([alice, bob]);

    const back = await join(code, roomId, BOB);
    const welcome = await back.next();
    expect(welcome).toMatchObject({ t: "welcome", state: { phase: "roundResult" } });
    // endsAt은 카운트다운 때 모두에게 보낸 원래 플레이 종료 시각(match.playEndsAt) 그대로다.
    // 이 테스트는 알람을 앞당겨(elapse) 결과에 일찍 들어가므로, 결과에 들어간 시각이 아니라 처음 값이어야 한다 (SPEC M5-69)
    expect(await back.next()).toEqual(announce);
    expect(await back.next()).toEqual(result);
    back.send({ t: "ping", c: 7 });
    expect(await back.next()).toMatchObject({ t: "pong", c: 7 });
  });

  it("최종 결과에서는 round·result를 다시 보내지 않는다", async () => {
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    await expectPhase([alice, bob], "countdown", countdownOf("gugudan"));
    await elapse(roomId); // playing
    await everyone([alice, bob]);
    await elapse(roomId); // roundResult
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId); // final
    await everyone([alice, bob]);
    await everyone([alice, bob]);

    const back = await join(code, roomId, BOB);
    expect(await back.next()).toMatchObject({ t: "welcome", state: { phase: "final" } });
    back.send({ t: "ping", c: 7 });
    expect(await back.next()).toMatchObject({ t: "pong", c: 7 });
  });
});

describe("방장 권한·페이즈 검사", () => {
  it("방장이 아닌 사람의 start·rematch는 notHost, 경기는 시작되지 않는다", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob(["gugudan"]);
    bob.send({ t: "start" });
    expect(await bob.next()).toEqual({ t: "error", code: "notHost" });
    expect(await events(roomId)).toEqual([]);

    alice.send({ t: "start" });
    await playRound(roomId, [alice, bob], 1);
    await elapse(roomId);
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    bob.send({ t: "rematch" });
    expect(await bob.next()).toEqual({ t: "error", code: "notHost" });
  });

  it("경기 중 start, 로비의 rematch, 경기 중 설정 변경은 무시한다", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "rematch" });
    alice.send({ t: "start" });
    const announce = await everyone([alice, bob]);
    expect(announce).toMatchObject({ t: "round", round: 1 });
    await everyone([alice, bob]);
    const [scheduled] = await events(roomId);

    alice.send({ t: "start" });
    alice.send({ t: "settings", settings: { ...DEFAULT_SETTINGS, rounds: ["gugudan"] } });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 그 사이 다른 메시지 없음
    expect(await events(roomId)).toEqual([scheduled]);
  });
});

describe("게임 선택·시작 검사 (M3-2)", () => {
  it("라운드마다 한 게임을 match.played에 쌓아 저장하고, 무작위 라운드는 나온 게임을 다시 고르지 않는다 (Q14)", async () => {
    // 등록된 게임 수와 상관없이 성립하도록 어느 게임이 나올지는 단언하지 않는다 (게임이 5개 이상이면 겹치지 않는다)
    const ROUNDS = 5;
    expect(ROOM_GAME_IDS.length).toBeGreaterThanOrEqual(ROUNDS);
    const { roomId, alice, bob } = await roomWithAliceAndBob(Array(ROUNDS).fill("random"));
    const clients = [alice, bob];
    alice.send({ t: "start" });
    const announced: string[] = [];
    for (let round = 1; round <= ROUNDS; round++) {
      const msg = await everyone(clients);
      expect(msg).toMatchObject({ t: "round", round });
      announced.push((msg as { gameId: string }).gameId);
      await expectPhase(clients, "countdown", countdownOf(announced.at(-1)!));
      await elapse(roomId);
      expect(await everyone(clients)).toMatchObject({ t: "state", patch: { phase: "playing" } });
      await elapse(roomId);
      expect(await everyone(clients)).toMatchObject({ t: "result" });
      // 공개 시간(revealSec)이 있는 게임(원 그리기 등, 2명도 뽑힌다)은 결과 화면이 그만큼 길다
      const id = announced.at(-1)! as keyof typeof games;
      await expectPhase(clients, "roundResult", roundResultMs(games[id].manifest));
      if (round < ROUNDS) await elapse(roomId);
    }
    const saved = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get<{ match: { played: string[] } }>("state"),
    );
    expect(saved?.match.played).toEqual(announced);
    expect(new Set(announced).size).toBe(ROUNDS);
    for (const id of announced) expect(ROOM_GAME_IDS).toContain(id);
  });

  it("지정 게임으로 시작할 수 없는 설정이면 badSettings, 경기는 시작되지 않는다 (Q15)", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob();
    // 배포로 게임이 빠졌는데 설정에 남아 있는 방 (등록된 게임은 모두 1~12명이라 인원으로는 만들 수 없다)
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      (room as unknown as { state: { settings: { rounds: string[] } } }).state.settings.rounds = [
        "gone",
      ];
    });
    alice.send({ t: "start" });
    expect(await alice.next()).toEqual({ t: "error", code: "badSettings" });
    bob.send({ t: "ping", c: 1 });
    expect(await bob.next()).toMatchObject({ t: "pong" }); // 경기 메시지 없음
    expect(await events(roomId)).toEqual([]);
  });
});

describe("무작위에서 뺄 게임 (M5-74)·경기 중 인원 변동 (Q19)", () => {
  /** 이 게임만 남기고 모두 뺀 목록 */
  const allBut = (...keep: string[]) => ROOM_GAME_IDS.filter((id) => !keep.includes(id));

  it("뺀 게임은 무작위로 나오지 않고, 뒤 라운드에 지정한 게임도 앞 무작위 라운드에 나오지 않는다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    // 구구단·미로만 남겼고 2라운드가 구구단 → 1라운드 무작위는 미로뿐
    alice.send({
      t: "settings",
      settings: {
        ...DEFAULT_SETTINGS,
        rounds: ["random", "gugudan"],
        excluded: allBut("gugudan", "maze"),
      },
    });
    await alice.next();
    await bob.next();
    alice.send({ t: "start" });
    expect(await everyone([alice, bob])).toMatchObject({ t: "round", round: 1, gameId: "maze" });
  });

  it("무작위 후보가 남지 않으면 start는 badSettings, 경기는 시작되지 않는다", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send({
      t: "settings",
      settings: { ...DEFAULT_SETTINGS, rounds: ["random", "gugudan"], excluded: allBut("gugudan") },
    });
    await alice.next();
    await bob.next();
    alice.send({ t: "start" });
    expect(await alice.next()).toEqual({ t: "error", code: "badSettings" });
    expect(await events(roomId)).toEqual([]);
  });

  /**
   * 앨리스·밥·캐럴(3명)이 1라운드(구구단)를 마친 뒤 캐럴의 자리가 빠진 상태로 만든다 (유예 만료와 같다).
   * 남긴 게임은 눈치 숫자(3~12명, 2명 불가)뿐이라 지금 인원(2명)으로 고르면 무작위 라운드에 나올 게임이 없다
   */
  async function afterCarolLeft(rounds: string[]) {
    const room = await newRoom();
    const alice = await join(room.code, room.roomId, ALICE);
    await alice.next();
    const bob = await join(room.code, room.roomId, BOB);
    await bob.next();
    await alice.next();
    const carol = await join(room.code, room.roomId, CAROL);
    await carol.next();
    await alice.next();
    await bob.next();
    alice.send({
      t: "settings",
      settings: { ...DEFAULT_SETTINGS, rounds, excluded: allBut("unique-pick") },
    });
    await alice.next();
    await bob.next();
    alice.send({ t: "start" });
    const clients = [alice, bob];
    expect(await everyone(clients)).toMatchObject({ t: "round", round: 1, gameId: "gugudan" });
    await everyone(clients); // countdown
    await elapse(room.roomId);
    await everyone(clients); // playing
    await elapse(room.roomId);
    expect(await everyone(clients)).toMatchObject({ t: "result" });
    expect(await everyone(clients)).toMatchObject({ t: "state", patch: { phase: "roundResult" } });
    await runInDurableObject(roomStub(room.roomId), (r: GameRoom) => {
      const state = (r as unknown as { state: { players: { id: string }[] } }).state;
      state.players = state.players.filter((p) => p.id !== "g_carol");
    });
    return { ...room, alice, bob, clients };
  }

  it("경기 중 인원이 줄어도 시작 인원으로 고른다: 3명으로 시작해 2명이 돼도 눈치 숫자 라운드를 그대로 한다 (Q19)", async () => {
    const { roomId, clients } = await afterCarolLeft(["gugudan", "random", "gugudan"]);
    await elapse(roomId);
    expect(await everyone(clients)).toMatchObject({ t: "round", round: 2, gameId: "unique-pick" });
    expect(await everyone(clients)).toMatchObject({ t: "state", patch: { phase: "countdown" } });
    const saved = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get<{ players: unknown[]; match: { playerCount: number } }>("state"),
    );
    expect(saved?.players).toHaveLength(2);
    expect(saved?.match.playerCount).toBe(3);
  });

  it("지정 게임도 경기 중 인원과 상관없이 그대로 한다 (Q19)", async () => {
    const { roomId, clients } = await afterCarolLeft(["gugudan", "unique-pick"]);
    await elapse(roomId);
    expect(await everyone(clients)).toMatchObject({ t: "round", round: 2, gameId: "unique-pick" });
  });
});

describe("점수·최종 순위 (M3-3)", () => {
  it("라운드 결과에 이번 라운드 점수, 최종 결과에 총점과 동점 처리한 최종 순위를 보낸다", async () => {
    // 문제열형 runner가 낼 순위를 대신 정한다: 총점 2:2, 1위 횟수 2:2 → 마지막 라운드 1위인 밥이 앞 (Q45)
    const rankings = [
      [entry("g_alice", 1), entry("g_bob", 2)],
      [entry("g_alice", 1), entry("g_bob", 1)],
      [entry("g_bob", 1), entry("g_alice", 2)],
    ];
    const end = vi.spyOn(runners.parallel, "end");
    for (const r of rankings) end.mockReturnValueOnce(r);
    try {
      // parallel runner를 스파이하므로 세 라운드 모두 문제열형(구구단)으로 지정한다
      const { roomId, alice, bob } = await roomWithAliceAndBob(["gugudan", "gugudan", "gugudan"]);
      const clients = [alice, bob];
      alice.send({ t: "start" });
      const roundScores = [
        { g_alice: 1, g_bob: 0 },
        { g_alice: 1, g_bob: 1 },
        { g_bob: 1, g_alice: 0 },
      ];
      for (const [i, scores] of roundScores.entries()) {
        await everyone(clients); // round
        await everyone(clients); // countdown
        await elapse(roomId);
        await everyone(clients); // playing
        await elapse(roomId);
        expect(await everyone(clients)).toEqual({ t: "result", ranking: rankings[i], scores });
        await everyone(clients); // roundResult
        await elapse(roomId);
      }
      expect(await everyone(clients)).toEqual({
        t: "result",
        ranking: [
          { playerId: "g_bob", rank: 1, value: 2 },
          { playerId: "g_alice", rank: 2, value: 2 },
        ],
        scores: { g_alice: 2, g_bob: 2 },
      });
      expect(await everyone(clients)).toMatchObject({ t: "state", patch: { phase: "final" } });
    } finally {
      end.mockRestore();
    }
  });
});

describe("예약", () => {
  it("늦거나 두 번 온 마감 알람(지난 페이즈·라운드)은 아무 일도 하지 않는다", async () => {
    const { roomId, alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId);
    const playing = await everyone([alice, bob]);
    expect(playing).toMatchObject({ patch: { phase: "playing" } });
    const [scheduled] = await events(roomId);

    // 이미 끝난 카운트다운의 마감 알람이 한 번 더 온 상황
    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) => {
      state.storage.sql.exec(
        "INSERT INTO room_events (at, kind, key, data) VALUES (?, 'phaseEnd', 'stale', ?)",
        Date.now() - 1,
        JSON.stringify({ phase: "countdown", round: 1 }),
      );
    });
    await runDurableObjectAlarm(roomStub(roomId));
    alice.send({ t: "ping", c: 1 });
    // 틱 스냅샷 말고는 아무 메시지도 오지 않았다 (한 무대형 라운드면 snap은 계속 온다, M4-1)
    expect(await nextRoomMsg(alice)).toMatchObject({ t: "pong" });
    expect(await events(roomId)).toEqual([scheduled]);
  });

  it("DO가 경기 중에 다시 시작해도 저장된 페이즈·예약으로 이어서 진행한다", async () => {
    // 게임을 지정해 둔다: 이 테스트가 보는 것은 재시작이지 어느 게임이 뽑히느냐가 아니다
    // 라운드 상태를 메모리에만 두는 게임(인내의 계단)이라 재시작하면 그 라운드 순위를 잃는다
    const { code, roomId, alice, bob } = await roomWithAliceAndBob(["patience-stairs"]);
    alice.send({ t: "start" });
    await everyone([alice, bob]);
    await everyone([alice, bob]);
    await elapse(roomId);
    const playing = await everyone([alice, bob]);
    const playEnds = (playing.patch as { endsAt: number }).endsAt;

    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.abort("restart"),
    ).catch(() => {});
    for (const c of [alice, bob]) await c.closed();

    const back = await join(code, roomId, ALICE);
    expect(await back.next()).toMatchObject({
      t: "welcome",
      state: { phase: "playing", endsAt: playEnds },
    });
    // 재접속이라 지금 라운드를 다시 알려 준다 (M3-12). 플레이 중이므로 endsAt은 페이즈 마감과 같다
    expect(await back.next()).toMatchObject({
      t: "round",
      round: 1,
      gameId: STAIRS.id,
      endsAt: playEnds,
    });
    const rows = await events(roomId);
    expect(rows.filter((r) => r.kind === "phaseEnd")).toEqual([
      { at: playEnds, kind: "phaseEnd", data: JSON.stringify({ phase: "playing", round: 1 }) },
    ]);
    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) => {
      state.storage.sql.exec("UPDATE room_events SET at = ? WHERE kind = 'phaseEnd'", 0);
    });
    await runDurableObjectAlarm(roomStub(roomId));
    // DO가 다시 시작해 라운드 상태(메모리)를 잃었으므로 순위 없이 넘어간다 (SPEC Q53)
    expect(await back.next()).toEqual({ t: "result", ranking: [], scores: {} });
    expect(await back.next()).toMatchObject({ t: "state", patch: { phase: "roundResult" } });
  });
});
