// 오늘의 도전 API (SPEC M10-9, ARCHITECTURE §10). 게스트 1명의 그날 첫 시작 판만 기록하고, 시간은 서버가 잰다.
// 완주는 브라우저가 보낸 수 목록을 서버가 처음부터 다시 둬서 확인한다 (packages/games/daily.ts replayDaily).
// 그날의 게임·시드는 daily_challenges에 고정한다: 없으면 지난 도전 게임의 다음 게임과 날짜 시드로 만들어 넣는다
import {
  DAILY_DURATION_SEC,
  dailyChallenge,
  dailyDateKey,
  dailySeed,
  isDailyGame,
  isDateKey,
  nextDailyAt,
  nextDailyGame,
  replayDaily,
  type DailyChallenge,
} from "@hocade/games/daily";
import { checkNickname } from "@hocade/shared";
import { and, asc, count, desc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { z } from "zod";
import { dailyChallenges, dailyRecords } from "./db/schema";
import { signToken, verifyGuestToken, verifyToken } from "./token";

/** 랭킹에 보이는 인원 */
export const DAILY_TOP = 3;
/** 완주 요청이 제한시간 뒤 이만큼까지 늦게 와도 받는다 (마지막 수와 요청 사이 네트워크) */
export const DAILY_GRACE_MS = 5000;
/** 조회 응답 엣지 캐시 (SPEC Q10, 2026-12-11 결정). 3위 안 기록이 들어오면 그 데이터센터 캐시는 지운다 */
export const DAILY_CACHE_SEC = 60;
/** 수 목록 상한. 10분 동안 사람이 둘 수 있는 수보다 넉넉히 */
export const DAILY_MAX_MOVES = 3000;
const MAX_BODY = 64 * 1024;
/** 오늘의 도전 기록 보관 기간 (판 기록과 같은 90일, 개인정보처리방침) */
export const DAILY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

const StartRequestSchema = z.object({
  guestToken: z.string().max(1024),
  nickname: z.string().max(256),
});

const FinishRequestSchema = z.object({
  runToken: z.string().max(1024),
  moves: z.array(z.unknown()).max(DAILY_MAX_MOVES),
});

const RunPayloadSchema = z.object({
  gid: z.string().min(1).max(128),
  date: z.string().refine(isDateKey),
  /** 시작 때 쓴 게임·시드. 서명돼 있어 완주 확인에 D1을 다시 읽지 않는다 */
  game: z.string().refine(isDailyGame),
  seed: z.number().int(),
  st: z.number(),
  exp: z.number(),
});

export interface DailyRankRow {
  nickname: string;
  timeMs: number;
}

/** 내 기록. timeMs가 null이면 시작했지만 못 풀었다 */
export interface DailyMine {
  timeMs: number | null;
  rank: number | null;
  finishers: number;
}

function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  return Response.json(body, { ...init, headers });
}

function publicChallenge(c: DailyChallenge, now: number) {
  return { ...c, nextAt: nextDailyAt(now) };
}

/** 조회 응답 캐시 키. 날짜가 들어 있어 자정에는 새 키로 바로 넘어간다 */
function cacheKey(requestUrl: string, date: string): Request {
  return new Request(new URL(`/api/daily?date=${date}`, requestUrl).toString());
}

async function allowDaily(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return (await env.DAILY_LIMITER.limit({ key: ip })).success;
}

async function readBody(request: Request): Promise<unknown | Response> {
  const text = await request.text();
  if (text.length > MAX_BODY) return json({ error: "too_large" }, { status: 413 });
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * 그날의 도전. D1에 있으면 그 값, 없으면 지난 도전(가장 최근 날짜)의 다음 게임과 날짜 시드로 넣는다.
 * 동시에 두 요청이 넣어도 먼저 들어간 행 하나만 남고(ON CONFLICT DO NOTHING) 둘 다 그 행을 다시 읽는다.
 * 목록에서 뺀 게임이 들어 있으면 저장된 행은 두고 날짜로 정한 게임을 쓴다
 */
export async function challengeOf(
  d1: D1Database,
  date: string,
  now: number,
): Promise<DailyChallenge> {
  const db = drizzle(d1);
  const read = async () =>
    (await db.select().from(dailyChallenges).where(eq(dailyChallenges.date, date)))[0];
  let row = await read();
  if (!row) {
    const [prev] = await db
      .select({ gameId: dailyChallenges.gameId })
      .from(dailyChallenges)
      .where(lt(dailyChallenges.date, date))
      .orderBy(desc(dailyChallenges.date))
      .limit(1);
    await db
      .insert(dailyChallenges)
      .values({
        date,
        gameId: nextDailyGame(date, prev?.gameId ?? null),
        seed: dailySeed(date),
        createdAt: now,
      })
      .onConflictDoNothing();
    row = (await read())!;
  }
  const gameId = isDailyGame(row.gameId) ? row.gameId : nextDailyGame(date, null);
  return dailyChallenge(date, gameId, row.seed >>> 0);
}

/** 그날 1~3위 (완주한 사람만, 시간 → 먼저 낸 순) */
export async function topRecords(d1: D1Database, date: string): Promise<DailyRankRow[]> {
  const rows = await drizzle(d1)
    .select({ nickname: dailyRecords.nickname, timeMs: dailyRecords.timeMs })
    .from(dailyRecords)
    .where(and(eq(dailyRecords.date, date), isNotNull(dailyRecords.timeMs)))
    .orderBy(asc(dailyRecords.timeMs), asc(dailyRecords.finishedAt))
    .limit(DAILY_TOP);
  return rows.map((r) => ({ nickname: r.nickname, timeMs: r.timeMs! }));
}

/** 내 기록과 순위. 그날 시작한 적이 없으면 null */
export async function mineOf(d1: D1Database, date: string, ref: string): Promise<DailyMine | null> {
  const db = drizzle(d1);
  const [row] = await db
    .select({ timeMs: dailyRecords.timeMs, finishedAt: dailyRecords.finishedAt })
    .from(dailyRecords)
    .where(and(eq(dailyRecords.date, date), eq(dailyRecords.playerRef, ref)));
  if (!row) return null;
  const finished = and(eq(dailyRecords.date, date), isNotNull(dailyRecords.timeMs));
  const [{ n: finishers }] = (await db
    .select({ n: count() })
    .from(dailyRecords)
    .where(finished)) as [{ n: number }];
  if (row.timeMs === null || row.finishedAt === null)
    return { timeMs: null, rank: null, finishers };
  const [{ n: ahead }] = (await db
    .select({ n: count() })
    .from(dailyRecords)
    .where(
      and(
        finished,
        or(
          lt(dailyRecords.timeMs, row.timeMs),
          and(eq(dailyRecords.timeMs, row.timeMs), lt(dailyRecords.finishedAt, row.finishedAt)),
        ),
      ),
    )) as [{ n: number }];
  return { timeMs: row.timeMs, rank: ahead + 1, finishers };
}

/**
 * GET /api/daily → { challenge, top }
 * 메인 화면마다 부르므로 응답을 엣지에 60초 둔다 (같은 데이터센터의 다음 요청은 D1을 읽지 않는다)
 */
export async function handleDailyLookup(
  request: Request,
  env: Env,
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "GET") {
    return json({ error: "method_not_allowed" }, { status: 405, headers: { Allow: "GET" } });
  }
  const date = dailyDateKey(now);
  const key = cacheKey(request.url, date);
  const cached = await caches.default.match(key);
  if (cached) return cached;
  const res = json(
    {
      challenge: publicChallenge(await challengeOf(env.DB, date, now), now),
      top: await topRecords(env.DB, date),
    },
    { headers: { "Cache-Control": `public, max-age=${DAILY_CACHE_SEC}` } },
  );
  await caches.default.put(key, res.clone());
  return res;
}

/**
 * POST /api/daily/start { guestToken, nickname } → { mode, challenge, runToken?, mine }
 * 그날 처음이면 기록 판(mode "ranked", runToken 발급)이고, 이미 시작한 적이 있으면 연습 판(mode "practice")이다.
 * 연습은 브라우저에서만 돌고 서버에 아무것도 보내지 않는다
 */
export async function handleDailyStart(
  request: Request,
  env: Env,
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, { status: 405, headers: { Allow: "POST" } });
  }
  if (!env.AUTH_SECRET) return json({ error: "misconfigured" }, { status: 500 });
  if (!(await allowDaily(request, env))) return json({ error: "rate_limited" }, { status: 429 });
  const raw = await readBody(request);
  if (raw instanceof Response) return raw;
  const body = StartRequestSchema.safeParse(raw).data;
  if (!body) return json({ error: "bad_request" }, { status: 400 });
  const guestId = await verifyGuestToken(env.AUTH_SECRET, body.guestToken, now);
  if (!guestId) return json({ error: "bad_guest_token" }, { status: 401 });
  const nick = checkNickname(body.nickname);
  if (!nick.ok) return json({ error: "bad_nickname", reason: nick.reason }, { status: 400 });

  const challenge = await challengeOf(env.DB, dailyDateKey(now), now);
  const inserted = await drizzle(env.DB)
    .insert(dailyRecords)
    .values({
      date: challenge.date,
      gameId: challenge.gameId,
      playerRef: guestId,
      nickname: nick.nickname,
      startedAt: now,
    })
    .onConflictDoNothing()
    .returning({ date: dailyRecords.date });
  const pub = publicChallenge(challenge, now);
  if (inserted.length === 0) {
    return json({
      mode: "practice",
      challenge: pub,
      serverNow: now,
      mine: await mineOf(env.DB, challenge.date, guestId),
    });
  }
  const exp = now + (DAILY_DURATION_SEC * 1000 + DAILY_GRACE_MS);
  const runToken = await signToken(env.AUTH_SECRET, "daily", {
    gid: guestId,
    date: challenge.date,
    game: challenge.gameId,
    seed: challenge.seed,
    st: now,
    exp,
  });
  return json({ mode: "ranked", challenge: pub, serverNow: now, runToken, mine: null });
}

/**
 * POST /api/daily/finish { runToken, moves } → { mine }
 * 시간 = 완주 요청을 받은 서버 시각 − 시작 시각. 수 목록으로 다시 둬서 끝까지 풀었는지 확인하고, 그 판에 한 번만 반영한다
 */
export async function handleDailyFinish(
  request: Request,
  env: Env,
  now = Date.now(),
): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, { status: 405, headers: { Allow: "POST" } });
  }
  if (!env.AUTH_SECRET) return json({ error: "misconfigured" }, { status: 500 });
  if (!(await allowDaily(request, env))) return json({ error: "rate_limited" }, { status: 429 });
  const raw = await readBody(request);
  if (raw instanceof Response) return raw;
  const body = FinishRequestSchema.safeParse(raw).data;
  if (!body) return json({ error: "bad_request" }, { status: 400 });
  const run = RunPayloadSchema.safeParse(
    await verifyToken(env.AUTH_SECRET, "daily", body.runToken),
  ).data;
  if (!run) return json({ error: "bad_run_token" }, { status: 401 });
  if (now >= run.exp) return json({ error: "time_over" }, { status: 409 });
  if (!replayDaily(dailyChallenge(run.date, run.game, run.seed), body.moves)) {
    return json({ error: "not_solved" }, { status: 422 });
  }

  const timeMs = now - run.st;
  const updated = await drizzle(env.DB)
    .update(dailyRecords)
    .set({ timeMs, finishedAt: now })
    .where(
      and(
        eq(dailyRecords.date, run.date),
        eq(dailyRecords.playerRef, run.gid),
        eq(dailyRecords.startedAt, run.st),
        isNull(dailyRecords.timeMs),
      ),
    )
    .returning({ date: dailyRecords.date });
  if (updated.length === 0) return json({ error: "already_finished" }, { status: 409 });

  const mine = (await mineOf(env.DB, run.date, run.gid))!;
  if (mine.rank !== null && mine.rank <= DAILY_TOP) {
    await caches.default.delete(cacheKey(request.url, run.date));
  }
  return json({ mine });
}

/** 하루 한 번 (index.ts scheduled): 90일 지난 오늘의 도전 기록 삭제 */
export async function purgeOldDaily(d1: D1Database, now: number): Promise<number> {
  const removed = await drizzle(d1)
    .delete(dailyRecords)
    .where(lt(dailyRecords.startedAt, now - DAILY_RETENTION_MS))
    .returning({ date: dailyRecords.date });
  return removed.length;
}
