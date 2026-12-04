// M3-4: 문제열형 라운드 — 서버 채점 결과 = 클라이언트 generate() 결과, 문제당 한 번·순서대로(Q46), 공동 순위(Q47), 2초 묶음 저장(Q48)
import {
  createRng,
  type GameManifest,
  type GameModule,
  type ParallelRules,
  type ServerMsg,
} from "@hocade/shared";
import { games } from "@hocade/games";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoomStateSchema, type RoomContext, type RoomState } from "../room/context";
import { initialState } from "../room/lobby";
import { ANSWER_SAVE_DELAY_MS } from "../room/answerSave";
import { parallelRound } from "../room/parallelRound";
import { NOOP_MATCH_LOG } from "../matchLog";

// ── 더미 문제열형 게임: 덧셈. 정답 수가 점수 ───────────────────

type Puzzle = { a: number; b: number };
const rules: ParallelRules<{ max: number }, Puzzle, number> = {
  config: (d) => ({ max: d === "hard" ? 99 : 9 }),
  generate: (rng, cfg) => ({ a: rng.int(0, cfg.max), b: rng.int(0, cfg.max) }),
  check: (p, answer) => p.a + p.b === answer,
  score: (results) => results.filter((r) => r.correct).length,
};
const manifest: GameManifest = {
  id: "dummy-add",
  version: 1,
  kind: "parallel",
  players: { min: 1, max: 12 },
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 60,
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  input: { actions: ["number"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: [],
  status: "hidden",
};
const GAME = { manifest, rules } as unknown as GameModule;
const SEED = 20261125;

/** 클라이언트가 하는 일: round 메시지의 seed로 0번부터 차례로 문제를 만든다 */
function clientPuzzles(seed: number, difficulty: string, count: number): Puzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

// ── 가짜 RoomContext ──────────────────────────────────────

function fakeRoom(players: string[], difficulty = "normal") {
  const state: RoomState = {
    ...initialState(),
    code: "K7QM",
    phase: "playing",
    hostId: players[0]!,
    players: players.map((id, index) => ({ id, nickname: id, index, connected: true })),
    endsAt: Date.now() + manifest.durationSec * 1000,
    match: {
      round: 1,
      gameId: manifest.id,
      seed: SEED,
      played: [manifest.id],
      results: [],
      ranking: [],
    },
  };
  state.settings.difficulty = difficulty;
  const sent: ServerMsg[] = [];
  const ctx: RoomContext = {
    state,
    // runner는 ctx.games를 보지 않는다. 게임은 match가 인자로 넘긴다
    games: {},
    send: (_to, msg) => sent.push(msg),
    broadcast: (msg) => sent.push(msg),
    live: () => new Set(),
    reject: () => {},
    waiting: () => [],
    closeRoom: async () => {},
    metric: () => {},
    matchLog: NOOP_MATCH_LOG,
    schedule: async () => {},
    cancel: async () => {},
    save: vi.fn(async () => {}),
  };
  return { ctx, state, sent };
}

const as = (playerId: string) => ({ playerId, kind: "guest" as const, nickname: playerId });
const answer = (q: number, a: unknown, round = 1) => ({ t: "answer" as const, round, q, a });

async function started(players: string[], difficulty?: string) {
  const room = fakeRoom(players, difficulty);
  await parallelRound.start(room.ctx, GAME, SEED);
  return room;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("채점", () => {
  it("서버 채점 결과가 클라이언트가 seed로 만든 문제의 check 결과와 같다", async () => {
    const { ctx, state } = await started(["g_alice", "g_bob"]);
    const puzzles = clientPuzzles(SEED, "normal", 12);
    // 앨리스는 모두 정답, 밥은 짝수 번만 정답
    puzzles.forEach((p, q) => {
      parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(q, p.a + p.b));
      parallelRound.onMessage(ctx, GAME, as("g_bob"), answer(q, q % 2 === 0 ? p.a + p.b : -1));
    });
    const expected = (who: "alice" | "bob") =>
      puzzles.map((p, q) =>
        rules.check(p, who === "alice" ? p.a + p.b : q % 2 === 0 ? p.a + p.b : -1),
      );
    expect(state.parallel!.answers["g_alice"]!.map((r) => r.correct)).toEqual(expected("alice"));
    expect(state.parallel!.answers["g_bob"]!.map((r) => r.correct)).toEqual(expected("bob"));
    expect(state.parallel!.answers["g_bob"]!.map((r) => r.q)).toEqual([...puzzles.keys()]);

    expect(parallelRound.end(ctx, GAME)).toEqual([
      { playerId: "g_alice", rank: 1, value: 12 },
      { playerId: "g_bob", rank: 2, value: 6 },
    ]);
    expect(state.parallel).toBeNull();
  });

  it("난이도에 맞는 문제로 채점한다 (hard는 두 자리 수)", async () => {
    const { ctx, state } = await started(["g_alice"], "hard");
    const [p] = clientPuzzles(SEED, "hard", 1);
    expect(state.parallel!.difficulty).toBe("hard");
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, p!.a + p!.b));
    expect(state.parallel!.answers["g_alice"]![0]!.correct).toBe(true);
  });

  it("게임에 없는 난이도는 기본 난이도로 채점한다", async () => {
    const { ctx, state } = await started(["g_alice"], "easy");
    const [p] = clientPuzzles(SEED, "normal", 1);
    expect(state.parallel!.difficulty).toBe("normal");
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, p!.a + p!.b));
    expect(state.parallel!.answers["g_alice"]![0]!.correct).toBe(true);
  });

  it("메모리가 지워진 뒤(Hibernation·재시작)에도 저장된 seed로 문제를 다시 만들어 같은 결과로 채점한다", async () => {
    const first = await started(["g_alice"]);
    const puzzles = clientPuzzles(SEED, "normal", 6);
    for (const q of [0, 1, 2]) {
      parallelRound.onMessage(
        first.ctx,
        GAME,
        as("g_alice"),
        answer(q, puzzles[q]!.a + puzzles[q]!.b),
      );
    }
    // 같은 상태를 새 RoomContext로 감싼다 (메모리 캐시 없음)
    const again = fakeRoom(["g_alice"]);
    Object.assign(again.state, structuredClone(first.state));
    for (const q of [3, 4, 5]) {
      parallelRound.onMessage(
        again.ctx,
        GAME,
        as("g_alice"),
        answer(q, puzzles[q]!.a + puzzles[q]!.b),
      );
    }
    expect(again.state.parallel!.answers["g_alice"]!.every((r) => r.correct)).toBe(true);
    expect(again.state.parallel!.answers["g_alice"]).toHaveLength(6);
  });

  it("atMs는 서버가 받은 시각 - 플레이 시작(endsAt - 제한시간)", async () => {
    const { ctx, state } = await started(["g_alice"]);
    const before = Date.now() - (state.endsAt! - manifest.durationSec * 1000);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0));
    const after = Date.now() - (state.endsAt! - manifest.durationSec * 1000);
    const atMs = state.parallel!.answers["g_alice"]![0]!.atMs;
    expect(atMs).toBeGreaterThanOrEqual(before);
    expect(atMs).toBeLessThanOrEqual(after);
  });
});

describe("받지 않는 답 (문제당 한 번·순서대로, Q46)", () => {
  it("같은 문제에 두 번, 문제 건너뛰기는 무시한다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    const [p0, p1] = clientPuzzles(SEED, "normal", 2);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, -1)); // 0번 오답
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, p0!.a + p0!.b)); // 0번 재시도 → 무시
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(2, 0)); // 2번으로 건너뛰기 → 무시
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(1, p1!.a + p1!.b));
    expect(state.parallel!.answers["g_alice"]!.map((r) => [r.q, r.correct])).toEqual([
      [0, false],
      [1, true],
    ]);
  });

  it("다른 라운드 번호, 참가자가 아닌 사람, 제한시간이 지난 답은 무시한다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0, 2));
    parallelRound.onMessage(ctx, GAME, as("g_carol"), answer(0, 0));
    state.endsAt = Date.now(); // endsAt에 도달 (판정은 서버 절대 시각)
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0));
    expect(state.parallel!.answers).toEqual({});
  });

  it("input 메시지나 라운드 상태가 없을 때는 무시한다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), { t: "input", seq: 0, i: [{}] });
    expect(state.parallel!.answers).toEqual({});
    state.parallel = null;
    expect(() => parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0))).not.toThrow();
  });

  it("모양이 이상한 답(객체·문자열·check가 던지는 값)은 오답으로 기록하고 다음 문제로 간다", async () => {
    const throwing = {
      manifest,
      rules: {
        ...rules,
        check: (_p: Puzzle, a: unknown) =>
          a === "boom"
            ? (() => {
                throw new Error("x");
              })()
            : false,
      },
    } as unknown as GameModule;
    const { ctx, state } = fakeRoom(["g_alice"]);
    await parallelRound.start(ctx, throwing, SEED);
    for (const [q, a] of [
      [0, { x: 1 }],
      [1, "12"],
      [2, "boom"],
    ] as const) {
      parallelRound.onMessage(ctx, throwing, as("g_alice"), answer(q, a));
    }
    expect(state.parallel!.answers["g_alice"]!.map((r) => r.correct)).toEqual([
      false,
      false,
      false,
    ]);
  });
});

describe("순위 (Q47)", () => {
  it("tieBreak earliest면 같은 점수는 먼저 낸 사람이 위, 답을 안 낸 참가자도 score([])로 들어간다", async () => {
    const { ctx } = await started(["g_alice", "g_bob", "g_carol"]);
    const [p] = clientPuzzles(SEED, "normal", 1);
    // 두 답의 시각을 갈라 둔다 (같은 ms에 들어오면 공동 순위라 의도가 흐려진다)
    const base = Date.now();
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(base + 1_000);
    parallelRound.onMessage(ctx, GAME, as("g_bob"), answer(0, p!.a + p!.b));
    nowSpy.mockReturnValue(base + 2_000);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, p!.a + p!.b));
    nowSpy.mockRestore();
    expect(parallelRound.end(ctx, GAME)).toEqual([
      { playerId: "g_bob", rank: 1, value: 1 },
      { playerId: "g_alice", rank: 2, value: 1 },
      { playerId: "g_carol", rank: 3, value: 0 },
    ]);
  });

  it("tieBreak shared면 같은 점수는 낸 시각과 상관없이 공동 순위", async () => {
    const shared = {
      manifest: { ...manifest, scoring: { ...manifest.scoring, tieBreak: "shared" } },
      rules,
    } as unknown as GameModule;
    const { ctx } = fakeRoom(["g_alice", "g_bob", "g_carol"]);
    await parallelRound.start(ctx, shared, SEED);
    const [p] = clientPuzzles(SEED, "normal", 1);
    const base = Date.now();
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(base + 1_000);
    parallelRound.onMessage(ctx, shared, as("g_bob"), answer(0, p!.a + p!.b));
    nowSpy.mockReturnValue(base + 2_000);
    parallelRound.onMessage(ctx, shared, as("g_alice"), answer(0, p!.a + p!.b));
    nowSpy.mockRestore();
    expect(parallelRound.end(ctx, shared)).toEqual([
      { playerId: "g_alice", rank: 1, value: 1 },
      { playerId: "g_bob", rank: 1, value: 1 },
      { playerId: "g_carol", rank: 3, value: 0 },
    ]);
  });

  it("order가 asc인 게임은 작은 값이 앞", async () => {
    const asc = {
      manifest: { ...manifest, scoring: { ...manifest.scoring, metric: "time", order: "asc" } },
      rules: { ...rules, score: (r: unknown[]) => 100 - r.length },
    } as unknown as GameModule;
    const { ctx } = fakeRoom(["g_alice", "g_bob"]);
    await parallelRound.start(ctx, asc, SEED);
    parallelRound.onMessage(ctx, asc, as("g_bob"), answer(0, 0));
    expect(parallelRound.end(ctx, asc)).toEqual([
      { playerId: "g_bob", rank: 1, value: 99 },
      { playerId: "g_alice", rank: 2, value: 100 },
    ]);
  });

  it("참가자는 플레이 시작 때 자리에 있던 사람", async () => {
    const { ctx, state } = await started(["g_alice"]);
    state.players.push({ id: "g_late", nickname: "late", index: 1, connected: true });
    parallelRound.onMessage(ctx, GAME, as("g_late"), answer(0, 0));
    expect(parallelRound.end(ctx, GAME).map((e) => e.playerId)).toEqual(["g_alice"]);
  });
});

describe("value·record 훅 (10초세기처럼 답에 실린 숫자를 쓰는 게임, ADR-18)", () => {
  // 답이 숫자면 그 값을 value로, score는 value 합, record는 첫 value
  const valued = {
    manifest: { ...manifest, scoring: { metric: "time", order: "asc", tieBreak: "shared" } },
    rules: {
      ...rules,
      check: () => true,
      value: (_p: unknown, a: unknown) => (typeof a === "number" ? a : undefined),
      // 답이 없으면 가장 나쁜 값 (10초세기의 "멈추지 않음"과 같다)
      score: (r: { value?: number }[]) =>
        r.length === 0 ? 10_000 : r.reduce((s, x) => s + (x.value ?? 1000), 0),
      record: (r: { value?: number }[]) => r[0]?.value,
    },
  } as unknown as GameModule;

  it("value를 답안에 저장하고, 숫자가 아닌 답은 value 없이 저장한다", async () => {
    const { ctx, state } = fakeRoom(["g_alice"]);
    await parallelRound.start(ctx, valued, SEED);
    parallelRound.onMessage(ctx, valued, as("g_alice"), answer(0, 9770));
    parallelRound.onMessage(ctx, valued, as("g_alice"), answer(1, "9770"));
    const [first, second] = state.parallel!.answers["g_alice"]!;
    expect(first!.value).toBe(9770);
    expect("value" in second!).toBe(false);
  });

  it("value 훅이 던지거나 NaN을 내면 value 없이 저장한다", async () => {
    const bad = {
      manifest: valued.manifest,
      rules: {
        ...valued.rules,
        value: (_p: unknown, a: unknown) => {
          if (a === "boom") throw new Error("x");
          return Number.NaN;
        },
      },
    } as unknown as GameModule;
    const { ctx, state } = fakeRoom(["g_alice"]);
    await parallelRound.start(ctx, bad, SEED);
    parallelRound.onMessage(ctx, bad, as("g_alice"), answer(0, "boom"));
    parallelRound.onMessage(ctx, bad, as("g_alice"), answer(1, 1));
    expect(state.parallel!.answers["g_alice"]!.map((r) => "value" in r)).toEqual([false, false]);
  });

  it("Storage에서 다시 읽어도(RoomStateSchema) value가 남는다", async () => {
    const { ctx, state } = fakeRoom(["g_alice"]);
    await parallelRound.start(ctx, valued, SEED);
    parallelRound.onMessage(ctx, valued, as("g_alice"), answer(0, 9770));
    const restored = RoomStateSchema.parse(JSON.parse(JSON.stringify(state)));
    expect(restored.parallel!.answers["g_alice"]![0]!.value).toBe(9770);
  });

  it("end는 record 훅 값을 순위표에 싣고, 기록이 없는 사람은 record 키가 없다", async () => {
    const { ctx } = fakeRoom(["g_alice", "g_bob"]);
    await parallelRound.start(ctx, valued, SEED);
    parallelRound.onMessage(ctx, valued, as("g_alice"), answer(0, 230));
    expect(parallelRound.end(ctx, valued)).toEqual([
      { playerId: "g_alice", rank: 1, value: 230, record: 230 },
      { playerId: "g_bob", rank: 2, value: 10_000 },
    ]);
  });

  it("record 훅이 없는 게임의 순위표에는 record가 없다", async () => {
    const { ctx } = await started(["g_alice"]);
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0));
    expect("record" in parallelRound.end(ctx, GAME)[0]!).toBe(false);
  });
});

describe("10초세기 (M5-11): 브라우저 기록을 쓰고, 받은 시각과 2초 넘게 다르면 받은 시각", () => {
  const TEN = games["ten-seconds"] as unknown as GameModule;

  it("기록이 받은 시각과 가까우면 기록, 멀면 받은 시각. 순위표에 기록과 오차가 함께 실린다", async () => {
    const { ctx, state } = fakeRoom(["g_alice", "g_bob", "g_carol"]);
    state.endsAt = Date.now() + TEN.manifest.durationSec * 1000;
    await parallelRound.start(ctx, TEN, SEED);
    const playStart = state.endsAt - TEN.manifest.durationSec * 1000;
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(playStart + 10_100); // 통신 지연 0.1초
    parallelRound.onMessage(ctx, TEN, as("g_alice"), answer(0, 9_994));
    nowSpy.mockReturnValue(playStart + 13_000); // 3초 차이: 조작이나 시계 오류로 보고 받은 시각을 쓴다
    parallelRound.onMessage(ctx, TEN, as("g_bob"), answer(0, 10_000));
    parallelRound.onMessage(ctx, TEN, as("g_alice"), answer(1, 10_000)); // 기회는 한 번
    nowSpy.mockRestore();

    // 보통도 10초 초과·안 멈춤은 탈락이다 (M5-73). 받은 시각으로 대신한 기록(13.00초)도 같은 기준
    expect(parallelRound.end(ctx, TEN)).toEqual([
      { playerId: "g_alice", rank: 1, value: 10, record: 9_990 },
      { playerId: "g_bob", rank: 3, value: 3_000, record: 13_000, eliminated: true },
      { playerId: "g_carol", rank: 3, value: 10_000, eliminated: true },
    ]);
  });

  it("어려움 (M10-26): 10초를 넘긴 사람과 멈추지 않은 사람은 탈락, 공동 꼴찌", async () => {
    const { ctx, state } = fakeRoom(["g_alice", "g_bob", "g_carol"], "hard");
    state.endsAt = Date.now() + TEN.manifest.durationSec * 1000;
    await parallelRound.start(ctx, TEN, SEED);
    const playStart = state.endsAt - TEN.manifest.durationSec * 1000;
    const nowSpy = vi.spyOn(Date, "now");
    nowSpy.mockReturnValue(playStart + 9_100);
    parallelRound.onMessage(ctx, TEN, as("g_alice"), answer(0, 9_000));
    nowSpy.mockReturnValue(playStart + 10_100);
    parallelRound.onMessage(ctx, TEN, as("g_bob"), answer(0, 10_050));
    nowSpy.mockRestore();

    expect(parallelRound.end(ctx, TEN)).toEqual([
      { playerId: "g_alice", rank: 1, value: 1_000, record: 9_000 },
      { playerId: "g_bob", rank: 3, value: 50, record: 10_050, eliminated: true },
      { playerId: "g_carol", rank: 3, value: 10_000, eliminated: true },
    ]);
  });
});

describe("eliminated 훅 (M10-26)", () => {
  const base = { manifest, rules } as const;
  const withHook = (eliminated: () => unknown) =>
    ({ ...base, rules: { ...rules, eliminated } }) as unknown as GameModule;

  it("true인 사람만 eliminated가 실리고, 훅이 던지거나 true가 아니면 탈락이 아니다", async () => {
    for (const [hook, out] of [
      [() => true, true],
      [() => "yes", false],
      [
        () => {
          throw new Error("x");
        },
        false,
      ],
    ] as const) {
      const game = withHook(hook);
      const { ctx } = fakeRoom(["g_alice"]);
      await parallelRound.start(ctx, game, SEED);
      expect("eliminated" in parallelRound.end(ctx, game)[0]!).toBe(out);
    }
  });
});

describe("묶음 저장 (Q48)", () => {
  it("2초 안의 답안들은 한 번에 저장한다", async () => {
    const { ctx } = await started(["g_alice", "g_bob"]);
    const save = vi.mocked(ctx.save);
    save.mockClear(); // start의 저장
    for (const q of [0, 1, 2]) {
      parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(q, 0));
      parallelRound.onMessage(ctx, GAME, as("g_bob"), answer(q, 0));
    }
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(1);
    // 다음 답이 오면 다시 2초 뒤 한 번
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(3, 0));
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("라운드가 끝나면 기다리던 저장은 취소된다 (match가 결과와 함께 저장)", async () => {
    const { ctx } = await started(["g_alice"]);
    const save = vi.mocked(ctx.save);
    save.mockClear();
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0));
    parallelRound.end(ctx, GAME);
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).not.toHaveBeenCalled();
  });

  it("기다리는 사이 방이 정리됐으면(playing이 아님) 저장하지 않는다", async () => {
    const { ctx, state } = await started(["g_alice"]);
    const save = vi.mocked(ctx.save);
    save.mockClear();
    parallelRound.onMessage(ctx, GAME, as("g_alice"), answer(0, 0));
    Object.assign(state, initialState()); // closeRoom이 상태를 비운 것과 같다
    vi.advanceTimersByTime(ANSWER_SAVE_DELAY_MS);
    expect(save).not.toHaveBeenCalled();
  });
});
