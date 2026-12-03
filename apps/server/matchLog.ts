// D1 판 기록 (SPEC M7-21, ARCHITECTURE §10). 방 모듈(room/match.ts·lobby.ts)은 RoomContext.matchLog로만 부르고 D1을 모른다.
// GameRoom이 쓰기를 한 줄로 세워 순서대로 보낸다 (시작 INSERT보다 UPDATE가 먼저 가지 않게). 기다리지 않고, 실패해도
// 경기는 그대로 진행한다 (SPEC Q102 ③) — 기록보다 게임이 중요하다
import { and, eq, inArray, isNull, lt } from "drizzle-orm";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import type { BatchItem } from "drizzle-orm/batch";
import { matchExcluded, matches, matchPlayers, matchRounds } from "./db/schema";
import type { ClientInfo } from "./device";
import type { LeaveReason } from "./metrics";

/** 그 판에서 빠진 이유. finished는 최종 결과까지 남은 사람 */
export type EndReason = "finished" | LeaveReason;

/** 게스트 판 기록 보관 기간 (개인정보처리방침 2절, 2026-12-03 사용자 결정) */
export const MATCH_LOG_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export interface MatchStartLog {
  matchId: string;
  roomCode: string;
  startedAt: number;
  hostRef: string;
  roundCount: number;
  difficulty: string;
  players: { ref: string; nickname: string; client: ClientInfo }[];
  /** 무작위에서 뺀 게임. 무작위 라운드가 없으면 빈 배열로 넘긴다 */
  excluded: readonly string[];
}

/** 방 모듈이 부르는 기록. 모두 기다리지 않는다 */
export interface MatchLog {
  /** 경기 시작: matches, 참가자마다 match_players, match_excluded */
  start(log: MatchStartLog): void;
  /** 라운드 시작 (카운트다운 진입) */
  round(log: {
    matchId: string;
    roundNo: number;
    gameId: string;
    gameVersion: number;
    source: "pick" | "random";
    difficulty: string;
  }): void;
  /** 라운드 결과: 순위표 인원 */
  roundResult(log: { matchId: string; roundNo: number; playerCount: number }): void;
  /** 판 도중에 자리가 빠짐 */
  playerLeft(log: { matchId: string; playerRef: string; at: number; reason: EndReason }): void;
  /** 최종 결과: 판을 끝내고 남은 사람의 순위·총점 */
  finish(log: {
    matchId: string;
    at: number;
    players: { ref: string; rank: number | null; score: number | null }[];
  }): void;
  /** 경기 중 모두 나가 방이 닫힘. at은 끝난 시각(마지막 사람이 빠진 시각) */
  abandon(log: { matchId: string; at: number }): void;
}

/** 기록하지 않는 MatchLog (테스트의 가짜 RoomContext) */
export const NOOP_MATCH_LOG: MatchLog = {
  start: () => {},
  round: () => {},
  roundResult: () => {},
  playerLeft: () => {},
  finish: () => {},
  abandon: () => {},
};

type Db = DrizzleD1Database;
type Statement = BatchItem<"sqlite">;

/** MatchLog 호출 하나 → 한 번에 보낼 문장들. 판 ID가 빈 값(M7-20 전에 시작한 경기)이면 아무것도 쓰지 않는다 */
export function statementsFor<K extends keyof MatchLog>(
  db: Db,
  roomId: string,
  kind: K,
  log: Parameters<MatchLog[K]>[0],
): Statement[] {
  if (!log.matchId) return [];
  switch (kind) {
    case "start": {
      const s = log as MatchStartLog;
      return [
        db.insert(matches).values({
          id: s.matchId,
          roomId,
          roomCode: s.roomCode,
          startedAt: s.startedAt,
          status: "playing",
          hostRef: s.hostRef,
          playerCount: s.players.length,
          roundCount: s.roundCount,
          difficulty: s.difficulty,
        }),
        ...s.players.map((p) =>
          db.insert(matchPlayers).values({
            matchId: s.matchId,
            playerRef: p.ref,
            playerKind: "guest",
            nickname: p.nickname,
            device: p.client.device,
            inApp: p.client.inApp,
            country: p.client.country,
            isHost: p.ref === s.hostRef,
          }),
        ),
        ...s.excluded.map((gameId) =>
          db.insert(matchExcluded).values({ matchId: s.matchId, gameId }),
        ),
      ];
    }
    case "round": {
      const r = log as Parameters<MatchLog["round"]>[0];
      // 같은 라운드가 두 번 들어오는 경로는 지금 없다. 생기더라도(카운트다운 재진입 등) 판 기록 오류로 남기지 않는 방어용
      return [db.insert(matchRounds).values(r).onConflictDoNothing()];
    }
    case "roundResult": {
      const r = log as Parameters<MatchLog["roundResult"]>[0];
      return [
        db
          .update(matchRounds)
          .set({ playerCount: r.playerCount })
          .where(and(eq(matchRounds.matchId, r.matchId), eq(matchRounds.roundNo, r.roundNo))),
      ];
    }
    case "playerLeft": {
      const p = log as Parameters<MatchLog["playerLeft"]>[0];
      return [
        db
          .update(matchPlayers)
          .set({ leftAt: p.at, endReason: p.reason })
          .where(
            and(
              eq(matchPlayers.matchId, p.matchId),
              eq(matchPlayers.playerRef, p.playerRef),
              isNull(matchPlayers.leftAt),
            ),
          ),
      ];
    }
    case "finish": {
      const f = log as Parameters<MatchLog["finish"]>[0];
      return [
        db
          .update(matches)
          .set({ endedAt: f.at, status: "finished" })
          .where(eq(matches.id, f.matchId)),
        ...f.players.map((p) =>
          db
            .update(matchPlayers)
            .set({ leftAt: f.at, endReason: "finished", finalRank: p.rank, score: p.score })
            .where(
              and(
                eq(matchPlayers.matchId, f.matchId),
                eq(matchPlayers.playerRef, p.ref),
                isNull(matchPlayers.leftAt),
              ),
            ),
        ),
      ];
    }
    case "abandon": {
      const a = log as Parameters<MatchLog["abandon"]>[0];
      return [
        db
          .update(matches)
          .set({ status: "abandoned", endedAt: a.at })
          .where(and(eq(matches.id, a.matchId), eq(matches.status, "playing"))),
      ];
    }
  }
  return [];
}

/**
 * D1에 쓰는 MatchLog. 호출 순서대로 한 줄로 세워 보낸다. 호출 하나의 문장들은 db.batch 하나(한 트랜잭션)다.
 * 바인딩이 없거나(테스트·로컬 설정 누락) 쓰기가 실패하면 로그만 남긴다
 */
export function createMatchLog(
  d1: D1Database | undefined,
  roomId: () => string,
  track: (p: Promise<void>) => void = () => {},
): MatchLog {
  if (!d1) return NOOP_MATCH_LOG;
  const db = drizzle(d1);
  let queue: Promise<void> = Promise.resolve();
  const send =
    <K extends keyof MatchLog>(kind: K) =>
    (log: Parameters<MatchLog[K]>[0]) => {
      const statements = statementsFor(db, roomId(), kind, log);
      if (statements.length === 0) return;
      queue = queue
        .then(async () => {
          await db.batch(statements as [Statement, ...Statement[]]);
        })
        .catch((error: unknown) => {
          // 개인정보(닉네임 등)는 남기지 않는다
          console.error("matchLog failed", kind, log.matchId, String(error));
        });
      track(queue);
    };
  return {
    start: send("start"),
    round: send("round"),
    roundResult: send("roundResult"),
    playerLeft: send("playerLeft"),
    finish: send("finish"),
    abandon: send("abandon"),
  };
}

/**
 * 보관 기간이 지난 판 기록을 지운다 (하루 한 번 크론, index.ts scheduled). 하위 표를 먼저 지우고 판을 지운다.
 * 한 번에 batch판씩(D1은 쿼리 하나에 바인딩 값 100개까지), 지울 것이 없을 때까지
 */
export async function purgeOldMatches(d1: D1Database, now: number, batch = 90): Promise<number> {
  const db = drizzle(d1);
  const cutoff = now - MATCH_LOG_RETENTION_MS;
  let total = 0;
  for (;;) {
    const old = await db
      .select({ id: matches.id })
      .from(matches)
      .where(lt(matches.startedAt, cutoff))
      .limit(batch);
    if (old.length === 0) return total;
    const ids = old.map((m) => m.id);
    await db.batch([
      db.delete(matchPlayers).where(inArray(matchPlayers.matchId, ids)),
      db.delete(matchRounds).where(inArray(matchRounds.matchId, ids)),
      db.delete(matchExcluded).where(inArray(matchExcluded.matchId, ids)),
      db.delete(matches).where(inArray(matches.id, ids)),
    ]);
    total += ids.length;
  }
}
