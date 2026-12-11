// M10-9: 오늘의 도전 API. 첫 시작만 기록, 서버 시각으로 시간, 수 목록 다시 두기로 완주 확인, 조회 캐시
import { dailyAnswer, dailyDateKey, dailySeed, nextDailyGame } from "@hocade/games/daily";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { dailyChallenges } from "../db/schema";
import { drizzle } from "drizzle-orm/d1";
import {
  challengeOf,
  DAILY_GRACE_MS,
  handleDailyFinish,
  handleDailyLookup,
  handleDailyStart,
  purgeOldDaily,
} from "../daily";
import { issueGuestToken } from "../token";

const SECRET = "test-only-auth-secret";
const ORIGIN = "https://hocade.test";

/** 테스트마다 다른 날짜 (같은 D1·캐시를 쓰는 테스트끼리 섞이지 않게). 한국 시각 정오 */
let dayNo = 0;
function freshDay(): number {
  return Date.parse("2030-01-01T03:00:00Z") + ++dayNo * 24 * 60 * 60 * 1000;
}

let guestNo = 0;
async function guest(now: number) {
  return (await issueGuestToken(SECRET, `g_daily${++guestNo}`, now)).token;
}

let ipNo = 0;
const post = (path: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "CF-Connecting-IP": `203.0.113.${++ipNo % 250}` },
    body: JSON.stringify(body),
  });

/** 응답 본문 (테스트가 읽는 필드만) */
interface Body {
  mode?: string;
  runToken?: string;
  error?: string;
  challenge?: Record<string, unknown>;
  mine?: { timeMs: number | null; rank: number | null; finishers: number } | null;
}

async function start(now: number, guestToken: string, nickname = "수달") {
  const res = await handleDailyStart(post("/api/daily/start", { guestToken, nickname }), env, now);
  return { status: res.status, body: (await res.json()) as Body };
}

async function finish(now: number, runToken: string, moves: unknown[]) {
  const res = await handleDailyFinish(post("/api/daily/finish", { runToken, moves }), env, now);
  return { status: res.status, body: (await res.json()) as Body };
}

async function lookup(now: number) {
  const res = await handleDailyLookup(new Request(`${ORIGIN}/api/daily`), env, now);
  return (await res.json()) as {
    challenge: Record<string, unknown>;
    top: { nickname: string; timeMs: number }[];
  };
}

/** 그날 판의 정답 수 목록 */
async function answer(now: number) {
  return dailyAnswer(await challengeOf(env.DB, dailyDateKey(now), now));
}

describe("오늘의 도전 시작", () => {
  it("그날 첫 시작은 기록 판, 두 번째부터는 연습 판", async () => {
    const t = freshDay();
    const token = await guest(t);
    const first = await start(t, token);
    expect(first.status).toBe(200);
    expect(first.body.mode).toBe("ranked");
    expect(typeof first.body.runToken).toBe("string");
    expect(first.body.challenge).toMatchObject({
      date: dailyDateKey(t),
      difficulty: "very-hard",
      durationSec: 600,
    });

    const second = await start(t + 1000, token);
    expect(second.body).toMatchObject({
      mode: "practice",
      mine: { timeMs: null, rank: null, finishers: 0 },
    });
    expect(second.body.runToken).toBeUndefined();
  });

  it("다음 날에는 다시 기록 판", async () => {
    const t = freshDay();
    const token = await guest(t);
    await start(t, token);
    expect((await start(t + 24 * 60 * 60 * 1000, token)).body.mode).toBe("ranked");
  });

  it("게스트 토큰·닉네임이 틀리면 거부", async () => {
    const t = freshDay();
    expect((await start(t, "nope")).status).toBe(401);
    expect((await start(t, await guest(t), "   ")).status).toBe(400);
  });
});

describe("오늘의 도전 완주", () => {
  it("시간은 서버 시각 차이, 순위와 완주 인원을 준다", async () => {
    const t = freshDay();
    const run = (await start(t, await guest(t))).body.runToken!;
    const res = await finish(t + 83_450, run, await answer(t));
    expect(res).toEqual({ status: 200, body: { mine: { timeMs: 83_450, rank: 1, finishers: 1 } } });
  });

  it("같은 판을 두 번 제출하면 거부하고 기록은 처음 값 그대로", async () => {
    const t = freshDay();
    const token = await guest(t);
    const run = (await start(t, token)).body.runToken!;
    await finish(t + 50_000, run, await answer(t));
    expect((await finish(t + 20_000, run, await answer(t))).status).toBe(409);
    expect((await start(t + 60_000, token)).body.mine).toEqual({
      timeMs: 50_000,
      rank: 1,
      finishers: 1,
    });
  });

  it("다 풀지 않은 수 목록은 거부", async () => {
    const t = freshDay();
    const run = (await start(t, await guest(t))).body.runToken!;
    expect((await finish(t + 10_000, run, (await answer(t)).slice(0, -1))).body).toEqual({
      error: "not_solved",
    });
    expect((await finish(t + 10_000, run, [])).status).toBe(422);
  });

  it("제한시간 10분 + 여유를 넘기면 거부", async () => {
    const t = freshDay();
    const run = (await start(t, await guest(t))).body.runToken!;
    const limit = 600_000 + DAILY_GRACE_MS;
    expect((await finish(t + limit, run, await answer(t))).body).toEqual({ error: "time_over" });
    expect((await finish(t + limit - 1, run, await answer(t))).status).toBe(200);
  });

  it("다른 날의 정답·위조 토큰은 거부", async () => {
    const t = freshDay();
    const run = (await start(t, await guest(t))).body.runToken!;
    expect(
      (await finish(t + 1000, run, await answer(t + 2 * 24 * 60 * 60 * 1000 + 1))).status,
    ).toBe(422);
    expect((await finish(t + 1000, `${run}x`, await answer(t))).status).toBe(401);
  });

  it("같은 시간이면 먼저 낸 사람이 높은 순위", async () => {
    const t = freshDay();
    const a = (await start(t, await guest(t), "가")).body.runToken!;
    const b = (await start(t + 1000, await guest(t), "나")).body.runToken!;
    // b: 1초 늦게 시작해 1초 늦게 완주 → 같은 30초, finished_at이 늦다
    expect((await finish(t + 30_000, a, await answer(t))).body.mine?.rank).toBe(1);
    expect((await finish(t + 31_000, b, await answer(t))).body.mine).toEqual({
      timeMs: 30_000,
      rank: 2,
      finishers: 2,
    });
  });
});

describe("오늘의 도전 조회", () => {
  it("1~3위를 시간 순으로, 못 푼 사람은 빼고 준다", async () => {
    const t = freshDay();
    const times = [90_000, 40_000, 70_000, 55_000];
    for (const [i, ms] of times.entries()) {
      const run = (await start(t, await guest(t), `p${i}`)).body.runToken!;
      await finish(t + ms, run, await answer(t));
    }
    await start(t, await guest(t), "미완주");
    const { top, challenge } = await lookup(t + 100_000);
    expect(top).toEqual([
      { nickname: "p1", timeMs: 40_000 },
      { nickname: "p3", timeMs: 55_000 },
      { nickname: "p2", timeMs: 70_000 },
    ]);
    expect(challenge.date).toBe(dailyDateKey(t));
  });

  it("60초 캐시: 3위 밖 기록은 바로 보이지 않고, 3위 안 기록은 캐시를 지워 바로 보인다", async () => {
    const t = freshDay();
    for (const [i, ms] of [10_000, 20_000, 30_000].entries()) {
      const run = (await start(t, await guest(t), `q${i}`)).body.runToken!;
      await finish(t + ms, run, await answer(t));
    }
    expect((await lookup(t + 40_000)).top).toHaveLength(3);

    // 4위: 캐시가 남아 그대로
    const slow = (await start(t, await guest(t), "느림")).body.runToken!;
    await finish(t + 50_000, slow, await answer(t));
    expect((await lookup(t + 51_000)).top.map((r) => r.nickname)).toEqual(["q0", "q1", "q2"]);

    // 1위: 캐시를 지워 다음 조회에 바로 보인다
    const fast = (await start(t + 52_000, await guest(t), "빠름")).body.runToken!;
    await finish(t + 57_000, fast, await answer(t));
    expect((await lookup(t + 58_000)).top.map((r) => r.nickname)).toEqual(["빠름", "q0", "q1"]);
  });

  it("Worker 경로로 연결돼 있다", async () => {
    const res = await exports.default.fetch(`${ORIGIN}/api/daily`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    const post405 = await exports.default.fetch(`${ORIGIN}/api/daily`, { method: "POST" });
    expect(post405.status).toBe(405);
  });
});

describe("그날의 게임·시드 (D1 고정)", () => {
  const day = 24 * 60 * 60 * 1000;

  it("처음 요청 때 날짜 시드로 정해 넣고, 다음 날은 지난 게임의 다음 게임", async () => {
    const t = freshDay() + 1000 * day;
    const first = await challengeOf(env.DB, dailyDateKey(t), t);
    expect(first.seed).toBe(dailySeed(dailyDateKey(t)));
    const next = await challengeOf(env.DB, dailyDateKey(t + day), t + day);
    expect(next.gameId).toBe(nextDailyGame(dailyDateKey(t + day), first.gameId));
    expect(next.gameId).not.toBe(first.gameId);
    // 한 번 정한 값은 그대로
    expect(await challengeOf(env.DB, dailyDateKey(t), t + 5000)).toEqual(first);
  });

  it("미리 넣어 둔 행이 있으면 그 게임·시드로 기록 판이 돌아간다", async () => {
    const t = freshDay() + 2000 * day;
    const date = dailyDateKey(t);
    await drizzle(env.DB)
      .insert(dailyChallenges)
      .values({ date, gameId: "shape-fit", seed: 12345, createdAt: t });
    const res = await start(t, await guest(t));
    expect(res.body.challenge).toMatchObject({ date, gameId: "shape-fit", seed: 12345 });
    const done = await finish(t + 20_000, res.body.runToken!, await answer(t));
    expect(done.status).toBe(200);
  });

  it("한붓그리기 차례: 정답 줄로 완주하면 기록되고, 덜 그은 줄은 거부 (M10-48)", async () => {
    const t = freshDay() + 2500 * day;
    const date = dailyDateKey(t);
    await drizzle(env.DB)
      .insert(dailyChallenges)
      .values({ date, gameId: "one-stroke", seed: 777, createdAt: t });
    const token = await guest(t);
    const res = await start(t, token);
    expect(res.body.challenge).toMatchObject({ date, gameId: "one-stroke", seed: 777 });
    const moves = (await answer(t)) as { path: number[] }[];
    const short = await finish(t + 10_000, res.body.runToken!, [
      { path: moves[0]!.path.slice(0, -1) },
    ]);
    expect(short).toEqual({ status: 422, body: { error: "not_solved" } });
    const done = await finish(t + 20_000, res.body.runToken!, moves);
    expect(done.status).toBe(200);
    expect(done.body.mine).toMatchObject({ timeMs: 20_000, rank: 1, finishers: 1 });
  });

  it("목록에서 뺀 게임이 들어 있으면 날짜로 정한 게임을 쓴다", async () => {
    const t = freshDay() + 3000 * day;
    const date = dailyDateKey(t);
    await drizzle(env.DB)
      .insert(dailyChallenges)
      .values({ date, gameId: "gugudan", seed: 1, createdAt: t });
    expect((await challengeOf(env.DB, date, t)).gameId).toBe(nextDailyGame(date, null));
  });
});

describe("오늘의 도전 보관", () => {
  it("90일 지난 기록만 지운다", async () => {
    const t = freshDay();
    const token = await guest(t);
    await start(t, token, "옛날");
    const day = 24 * 60 * 60 * 1000;
    const exists = async () => (await start(t + 1000, token)).body.mode === "practice";
    await purgeOldDaily(env.DB, t + 90 * day);
    expect(await exists()).toBe(true);
    await purgeOldDaily(env.DB, t + 90 * day + 1);
    expect(await exists()).toBe(false);
  });
});
