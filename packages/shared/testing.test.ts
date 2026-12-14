// M1-3: 하네스가 정상 게임은 통과시키고, 계약을 어긴 게임은 잡아내는지 확인한다
import { describe, expect, it } from "vitest";
import type {
  BoardRules,
  GameManifest,
  LaneRules,
  ParallelRules,
  RealtimeRules,
  StandardInput,
} from "./game";
import { ROUND_RESULT_MS, roundResultMs } from "./game";
import { createRng, type Rng } from "./rng";
import {
  checkBoardContract,
  checkLaneContract,
  checkManifest,
  checkParallelContract,
  checkRealtimeContract,
} from "./testing";

// ── 더미 한 무대형: 1차원 위치를 움직이고, 0 미만으로 가면 탈락 ──────────────

interface DotState {
  t: number;
  dots: { id: string; x: number; out: boolean; outAt: number }[];
}
interface DotCfg {
  speed: number;
}

const realtimeManifest: GameManifest = {
  id: "dummy-dot",
  version: 1,
  kind: "realtime",
  players: { min: 1, max: 12 },
  difficulties: ["easy", "hard"],
  defaultDifficulty: "easy",
  durationSec: 5,
  scoring: { metric: "survival", order: "desc", tieBreak: "shared" },
  input: { actions: ["move"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tickRate: 20,
  tags: [],
};

const goodRealtime: RealtimeRules<DotCfg, DotState, StandardInput> = {
  config: (d) => ({ speed: d === "hard" ? 2 : 1 }),
  init: (players, rng) => ({
    t: 0,
    dots: players.map((p) => ({ id: p.id, x: rng.int(5, 10), out: false, outAt: 0 })),
  }),
  step(state, inputs, dtMs) {
    const t = state.t + dtMs;
    return {
      t,
      dots: state.dots.map((d) => {
        if (d.out) return d;
        const x = d.x + (inputs[d.id]?.move?.x ?? 0) * 0.5 - 0.05;
        return x < 0 ? { ...d, x, out: true, outAt: t } : { ...d, x };
      }),
    };
  },
  isOver: (s, elapsed) => elapsed >= 5000 || s.dots.every((d) => d.out),
  ranking(s) {
    const value = (d: DotState["dots"][number]) => (d.out ? d.outAt : s.t + 1);
    return s.dots.map((d) => ({
      playerId: d.id,
      value: value(d),
      rank: 1 + s.dots.filter((o) => value(o) > value(d)).length,
    }));
  },
  encode: (s) => ({ t: s.t, dots: s.dots.map((d) => ({ ...d })) }),
  decode: (data) => JSON.parse(JSON.stringify(data)) as DotState,
};

// ── 더미 문제열형: 덧셈 문제 ───────────────────────────────────

const parallelManifest: GameManifest = {
  ...realtimeManifest,
  id: "dummy-add",
  kind: "parallel",
  tickRate: undefined,
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  input: { actions: ["number"] },
};

const goodParallel: ParallelRules<{ max: number }, { a: number; b: number }, number> = {
  config: (d) => ({ max: d === "hard" ? 99 : 9 }),
  generate: (rng, cfg) => ({ a: rng.int(0, cfg.max), b: rng.int(0, cfg.max) }),
  check: (p, answer) => p.a + p.b === answer,
  score: (results) => results.filter((r) => r.correct).length,
};

describe("checkRealtimeContract", () => {
  it("정상 게임은 통과", () => {
    expect(checkRealtimeContract(realtimeManifest, goodRealtime)).toEqual([]);
  });

  it("Math.random 사용을 잡는다", () => {
    const rules = { ...goodRealtime, init: () => ({ t: Math.random(), dots: [] }) };
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.map((i) => i.check)).toContain("forbidden-api");
    expect(issues[0]?.message).toContain("Math.random");
  });

  it("Date.now 사용을 잡는다", () => {
    const rules = {
      ...goodRealtime,
      step: (s: DotState) => ({ ...s, t: Date.now() }),
    };
    expect(checkRealtimeContract(realtimeManifest, rules)[0]?.check).toBe("forbidden-api");
  });

  it("외부 상태에 의존하는 비결정성을 잡는다", () => {
    let calls = 0;
    const rules = {
      ...goodRealtime,
      step: (
        s: DotState,
        ...rest: Parameters<typeof goodRealtime.step> extends [unknown, ...infer R] ? R : never
      ) => {
        calls++;
        return { ...goodRealtime.step(s, ...rest), t: calls };
      },
    };
    expect(checkRealtimeContract(realtimeManifest, rules)[0]?.check).toBe("determinism");
  });

  it("decode가 필드를 잃으면 roundtrip 실패", () => {
    const rules = {
      ...goodRealtime,
      decode: (data: unknown) => ({ ...(data as DotState), t: 0 }),
    };
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.every((i) => i.check === "roundtrip")).toBe(true);
  });

  it("step이 rng를 쓰면 step-rng 실패 (브라우저가 판 전체를 미리 계산한다, ADR-24)", () => {
    const rules = {
      ...goodRealtime,
      step: (s: DotState, _i: unknown, dtMs: number, rng: Rng) => ({
        ...s,
        t: s.t + dtMs + rng.next(),
      }),
    };
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.map((i) => i.check)).toEqual(["step-rng", "step-rng", "step-rng", "step-rng"]);
  });

  it("step이 받은 상태를 바꾸면 step-pure 실패 (서버가 지난 상태로 되감기 판정을 한다, M4-22)", () => {
    const rules = {
      ...goodRealtime,
      step(state: DotState, inputs: Parameters<typeof goodRealtime.step>[1], dtMs: number) {
        const next = goodRealtime.step(state, inputs, dtMs, createRng(0));
        state.t = next.t; // 받은 상태를 고친다
        return next;
      },
    };
    // 받은 상태가 바뀌면 같은 상태를 다시 쓰는 다른 검사(roundtrip·step-rng)도 함께 깨진다. step-pure는 난이도·인원마다 잡힌다
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.filter((i) => i.check === "step-pure")).toHaveLength(4);
  });

  it("특정 난이도의 config 오류를 잡는다", () => {
    const rules = {
      ...goodRealtime,
      config: (d: string) => {
        if (d === "hard") throw new Error("hard 미구현");
        return { speed: 1 };
      },
    };
    expect(checkRealtimeContract(realtimeManifest, rules)).toEqual([
      { check: "config", message: 'config("hard"): hard 미구현' },
    ]);
  });

  it("ranking에서 참가자가 빠지면 잡는다", () => {
    const rules = { ...goodRealtime, ranking: (s: DotState) => goodRealtime.ranking(s).slice(1) };
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.map((i) => i.check)).toEqual(["ranking", "ranking", "ranking", "ranking"]);
  });

  it("최대 인원(12명)으로 init하다 터지면 잡는다", () => {
    const rules = {
      ...goodRealtime,
      init: (...args: Parameters<typeof goodRealtime.init>) => {
        if (args[0].length > 8) throw new Error("8명 초과 미지원");
        return goodRealtime.init(...args);
      },
    };
    const issues = checkRealtimeContract(realtimeManifest, rules);
    expect(issues.map((i) => i.message)).toEqual([
      "난이도 easy, 12명: 8명 초과 미지원",
      "난이도 hard, 12명: 8명 초과 미지원",
    ]);
  });

  it("kind가 다르면 거부", () => {
    expect(checkRealtimeContract(parallelManifest, goodRealtime)[0]?.check).toBe("manifest");
  });

  it("검사 후 Math.random·Date.now가 원래대로 복구된다", () => {
    checkRealtimeContract(realtimeManifest, {
      ...goodRealtime,
      init: () => ({ t: Math.random(), dots: [] }),
    });
    expect(typeof Math.random()).toBe("number");
    expect(typeof Date.now()).toBe("number");
  });
});

describe("checkParallelContract", () => {
  const solve = (p: { a: number; b: number }) => p.a + p.b;

  it("정상 게임은 통과 (정답 확인 포함)", () => {
    expect(checkParallelContract(parallelManifest, goodParallel, { solve })).toEqual([]);
  });

  it("generate의 Math.random 사용을 잡는다", () => {
    const rules = { ...goodParallel, generate: () => ({ a: Math.random(), b: 0 }) };
    expect(checkParallelContract(parallelManifest, rules)[0]?.check).toBe("forbidden-api");
  });

  it("check가 정답을 오답 처리하면 잡는다", () => {
    const rules = { ...goodParallel, check: () => false };
    const issues = checkParallelContract(parallelManifest, rules, { solve });
    expect(issues.map((i) => i.check)).toEqual(["generate", "generate"]);
  });

  it("score([])가 수가 아니면 잡는다", () => {
    const rules = { ...goodParallel, score: () => Number.NaN };
    expect(checkParallelContract(parallelManifest, rules)[0]?.check).toBe("score");
  });

  it("value 훅이 이상한 답에 던지면 잡는다", () => {
    const rules = {
      ...goodParallel,
      value: (_p: unknown, a: unknown) => (a as { ms: number }).ms,
    };
    expect(checkParallelContract(parallelManifest, rules)[0]?.check).toBe("score");
  });

  it("value가 숫자 아닌 답에 undefined를 내면 통과", () => {
    const rules = {
      ...goodParallel,
      value: (_p: unknown, a: unknown) =>
        typeof a === "number" && Number.isFinite(a) ? a : undefined,
      record: () => undefined,
    };
    expect(checkParallelContract(parallelManifest, rules)).toEqual([]);
  });

  it("record([])가 NaN이면 잡는다", () => {
    const rules = { ...goodParallel, record: () => Number.NaN };
    expect(checkParallelContract(parallelManifest, rules)[0]?.check).toBe("score");
  });
});

// ── 더미 판형: 숫자 카드 6장 중 정답 2장을 골라 제출 ─────────────────

type DBoard = { cards: number[]; answers: number[] };
type DPlay = { picked: number[]; submittedAt: number | null };
const boardManifest: GameManifest = {
  ...parallelManifest,
  id: "dummy-board",
  kind: "board",
  input: { actions: ["pointer"] },
};
const goodBoard: BoardRules<object, DBoard, DPlay> = {
  config: () => ({}),
  board: (rng) => ({ cards: rng.shuffle([1, 2, 3, 4, 5, 6]), answers: [0, 1] }),
  start: () => ({ picked: [], submittedAt: null }),
  move(_b, play, move, atMs) {
    const m = move as { cards?: unknown; submit?: unknown } | null;
    if (play.submittedAt !== null || !Array.isArray(m?.cards)) return play;
    const cards = m.cards.filter((c): c is number => Number.isInteger(c) && c >= 0 && c < 6);
    return { picked: cards.slice(0, 2), submittedAt: m.submit === true ? atMs : null };
  },
  result: (b, play, _cfg, endMs) => ({
    value: play.picked.filter((i) => b.answers.includes(i)).length,
    atMs: play.submittedAt ?? endMs,
  }),
};

describe("checkBoardContract", () => {
  const randomMove = (_b: DBoard, rng: { int(a: number, b: number): number }) => ({
    cards: [rng.int(0, 5)],
    submit: rng.int(0, 9) === 0,
  });

  it("정상 판형 게임은 통과", () => {
    expect(checkBoardContract(boardManifest, goodBoard, { randomMove })).toEqual([]);
  });

  it("kind가 board가 아니면 거부", () => {
    expect(checkBoardContract(parallelManifest, goodBoard)[0]?.check).toBe("manifest");
  });

  it("board의 Math.random 사용을 잡는다", () => {
    const rules = { ...goodBoard, board: () => ({ cards: [Math.random()], answers: [] }) };
    expect(checkBoardContract(boardManifest, rules)[0]?.check).toBe("forbidden-api");
  });

  it("이상한 수에 던지면 잡는다", () => {
    const rules = {
      ...goodBoard,
      move: (_b: DBoard, p: DPlay, m: unknown) => ((m as { cards: number[] }).cards ? p : p),
    };
    expect(checkBoardContract(boardManifest, rules)[0]?.check).toBe("score");
  });

  it("play가 JSON으로 왕복되지 않으면 잡는다 (DO Storage 저장)", () => {
    const rules = {
      ...goodBoard,
      start: () => ({ picked: [], submittedAt: null, at: new Date(0) }) as unknown as DPlay,
      move: (_b: DBoard, p: DPlay) => p,
    };
    expect(checkBoardContract(boardManifest, rules)[0]?.check).toBe("roundtrip");
  });

  it("result가 수가 아니면 잡는다", () => {
    const rules = { ...goodBoard, result: () => ({ value: Number.NaN }) };
    expect(checkBoardContract(boardManifest, rules)[0]?.check).toBe("score");
  });

  // M5-61: 모두의 play를 한꺼번에 보는 선택 훅. 고른 카드 수가 남과 겹치면 탈락
  const settled: BoardRules<object, DBoard, DPlay> = {
    ...goodBoard,
    settle(_b, plays) {
      const count = (p: DPlay) => p.picked.length;
      const all = Object.values(plays).map(count);
      return Object.fromEntries(
        Object.entries(plays).map(([id, p]) => [
          id,
          all.filter((n) => n === count(p)).length > 1
            ? { value: 0, eliminated: true as const }
            : { value: count(p) },
        ]),
      );
    },
  };

  it("settle이 있는 판형도 통과", () => {
    expect(checkBoardContract(boardManifest, settled, { randomMove })).toEqual([]);
  });

  it("settle이 참가자를 빠뜨리거나 수가 아닌 값을 내면 잡는다", () => {
    const missing = { ...goodBoard, settle: () => ({ p0: { value: 1 } }) };
    const issues = checkBoardContract(boardManifest, missing);
    // 난이도마다 빠진 p1·p2를 하나씩 지적한다
    expect(issues.every((i) => i.check === "score")).toBe(true);
    expect(issues.map((i) => /settle 결과의 (p\d)/.exec(i.message)?.[1])).toEqual(
      boardManifest.difficulties.flatMap(() => ["p1", "p2"]),
    );
    const nan = {
      ...goodBoard,
      settle: () => ({ p0: { value: Number.NaN }, p1: { value: 0 }, p2: { value: 0 } }),
    };
    expect(checkBoardContract(boardManifest, nan)[0]?.check).toBe("score");
  });

  it("settle이 같은 play에 다른 결과를 내면(결정적이지 않음) 잡는다", () => {
    let calls = 0;
    const flaky = {
      ...goodBoard,
      settle: () => {
        calls += 1;
        return { p0: { value: calls }, p1: { value: 0 }, p2: { value: 0 } };
      },
    };
    expect(checkBoardContract(boardManifest, flaky)[0]?.check).toBe("determinism");
  });

  // M5-69: 이 사람이 끝났는가. 제출하면 끝
  const withDone: BoardRules<object, DBoard, DPlay> = {
    ...goodBoard,
    done: (_b, play) => play.submittedAt !== null,
  };
  const afterManifest = { ...boardManifest, allDoneEndSec: 5 };

  it("done 훅과 allDoneEndSec가 함께 있으면 통과", () => {
    expect(checkBoardContract(afterManifest, withDone, { randomMove })).toEqual([]);
  });

  it("allDoneEndSec만 있고 done 훅이 없으면 거부 (M5-69)", () => {
    expect(checkBoardContract(afterManifest, goodBoard)).toEqual([
      { check: "manifest", message: "allDoneEndSec가 있으면 done 훅이 필요함" },
    ]);
  });

  it("done이 불리언이 아니거나, 시작부터 참이거나, Math.random을 쓰면 잡는다", () => {
    const notBool = { ...withDone, done: () => 1 as unknown as boolean };
    expect(checkBoardContract(boardManifest, notBool)[0]?.message).toMatch(
      /done\(start\)가 불리언이 아님/,
    );
    const already = { ...withDone, done: () => true };
    expect(checkBoardContract(boardManifest, already)[0]?.message).toMatch(/시작 play가 이미 done/);
    const random = { ...withDone, done: () => Math.random() > 2 };
    expect(checkBoardContract(boardManifest, random)[0]?.check).toBe("forbidden-api");
  });

  // M5-85: 판은 경기 시작 인원도 받는다. 인원마다 같은 시드면 같은 판이어야 한다
  it("인원으로 크기가 바뀌는 판도 통과하고, 인원 경계(1명·최대)마다 결정성을 본다", () => {
    const seen: number[] = [];
    const sized = {
      ...goodBoard,
      board: (rng: { shuffle<T>(a: T[]): T[] }, _cfg: object, count: number) => {
        seen.push(count);
        return {
          cards: rng.shuffle([1, 2, 3, 4, 5, 6]).slice(0, count > 4 ? 6 : 4),
          answers: [0, 1],
        };
      },
    };
    expect(checkBoardContract(boardManifest, sized, { randomMove })).toEqual([]);
    expect(new Set(seen)).toEqual(new Set([1, boardManifest.players.max]));
    let calls = 0;
    const flaky = {
      ...goodBoard,
      board: (_rng: unknown, _cfg: object, count: number) => ({
        cards: count === 1 ? [(calls += 1)] : [1],
        answers: [],
      }),
    };
    expect(checkBoardContract(boardManifest, flaky)[0]?.message).toMatch(/인원\(1명\)인데 다른 판/);
  });

  // M5-85: 공유 판. 칸 6개의 주인(자리 번호, 빈 칸 -1). 수 = 칸 번호, 누르면 내 칸
  type DShared = number[];
  const cellOf = (m: unknown) =>
    typeof m === "object" && m !== null && Number.isInteger((m as { cell?: unknown }).cell)
      ? (m as { cell: number }).cell
      : -1;
  const withShared: BoardRules<object, DBoard, DPlay, DShared> = {
    ...goodBoard,
    shared: () => [-1, -1, -1, -1, -1, -1],
    share(_b, sh, who, m) {
      const cell = cellOf(m);
      if (cell < 0 || cell >= sh.length) return sh;
      const next = [...sh];
      next[cell] = who.index;
      return next;
    },
    settle: (_b, plays, _cfg, _endMs, sh) =>
      Object.fromEntries(
        Object.keys(plays).map((id, i) => [
          id,
          { value: (sh ?? []).filter((o) => o === i).length },
        ]),
      ),
  };
  const cellMove = (_b: DBoard, rng: { int(a: number, b: number): number }) => ({
    cell: rng.int(0, 5),
  });

  it("공유 판(shared·share)이 있는 판형도 통과하고, settle은 끝난 공유 판을 받는다", () => {
    let got: DShared | undefined;
    const rules = {
      ...withShared,
      settle: (
        b: DBoard,
        plays: Record<string, DPlay>,
        cfg: object,
        endMs: number,
        sh?: DShared,
      ) => {
        got = sh;
        return withShared.settle!(b, plays, cfg, endMs, sh);
      },
    };
    expect(checkBoardContract(boardManifest, rules, { randomMove: cellMove })).toEqual([]);
    expect(got?.some((o) => o >= 0)).toBe(true);
  });

  it("shared·share 중 하나만 있으면 거부", () => {
    const only = { ...goodBoard, shared: () => [-1] };
    expect(checkBoardContract(boardManifest, only)).toEqual([
      { check: "manifest", message: "shared와 share는 둘 다 두거나 둘 다 두지 않음" },
    ]);
  });

  it("share가 받은 공유 판을 바꾸거나, JSON 값이 아니거나, 결정적이지 않거나, 이상한 수에 던지면 잡는다", () => {
    const mutate = {
      ...withShared,
      share: (_b: DBoard, sh: DShared, who: { index: number }) => {
        sh[0] = who.index;
        return sh;
      },
    };
    expect(checkBoardContract(boardManifest, mutate)[0]?.message).toMatch(/받은 공유 판을 바꿈/);
    const notJson = { ...withShared, shared: () => [Number.NaN] };
    expect(checkBoardContract(boardManifest, notJson)[0]?.check).toBe("roundtrip");
    let calls = 0;
    const flaky = {
      ...withShared,
      share: (_b: DBoard, sh: DShared) => [...sh, (calls += 1)],
    };
    expect(checkBoardContract(boardManifest, flaky)[0]?.check).toBe("determinism");
    const throws = {
      ...withShared,
      share: (_b: DBoard, sh: DShared, _w: unknown, m: unknown) => {
        if (cellOf(m) < 0) throw new Error("bad");
        return sh;
      },
    };
    expect(checkBoardContract(boardManifest, throws)[0]?.check).toBe("score");
    const random = {
      ...withShared,
      share: (_b: DBoard, sh: DShared) => (Math.random() > 2 ? [] : sh),
    };
    expect(checkBoardContract(boardManifest, random)[0]?.check).toBe("forbidden-api");
  });

  it("settle의 Date.now 사용을 잡는다", () => {
    const rules = {
      ...goodBoard,
      settle: () => ({ p0: { value: Date.now() }, p1: { value: 0 }, p2: { value: 0 } }),
    };
    expect(checkBoardContract(boardManifest, rules)[0]?.check).toBe("forbidden-api");
  });
});

describe("checkManifest", () => {
  it("정상 매니페스트는 통과", () => {
    expect(checkManifest(realtimeManifest)).toEqual([]);
  });

  it("인원 범위·기본 난이도·제한시간 오류를 모두 잡는다", () => {
    const issues = checkManifest({
      ...realtimeManifest,
      players: { min: 0, max: 13 },
      defaultDifficulty: "normal",
      durationSec: 0,
    });
    expect(issues.map((i) => i.message)).toEqual([
      "players.min(0) < 1",
      "players.max(13) > 방 최대 인원 12",
      "defaultDifficulty(normal)가 difficulties에 없음",
      "durationSec(0) ≤ 0",
    ]);
  });

  it("parallel 게임의 tickRate는 거부", () => {
    expect(checkManifest({ ...parallelManifest, tickRate: 20 })).toEqual([
      { check: "manifest", message: "tickRate는 실시간형(realtime·lane) 전용" },
    ]);
  });

  it("revealSec은 양의 정수만 (SPEC M5-62)", () => {
    expect(checkManifest({ ...parallelManifest, revealSec: 10 })).toEqual([]);
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(checkManifest({ ...parallelManifest, revealSec: bad })).toEqual([
        { check: "manifest", message: `revealSec(${bad})는 양의 정수` },
      ]);
    }
  });

  it("scoring.decimals는 points에서 1·2, time에서 1~3 (SPEC Q135·Q136)", () => {
    const points = { ...parallelManifest.scoring, metric: "points" as const };
    expect(checkManifest({ ...parallelManifest, scoring: { ...points, decimals: 1 } })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, scoring: { ...points, decimals: 2 } })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, scoring: { ...points, decimals: 3 } })).toEqual([
      { check: "manifest", message: "scoring.decimals(3)는 points에서 1 또는 2" },
    ]);
    const time = { ...points, metric: "time" as const };
    for (const decimals of [1, 2, 3] as const) {
      expect(checkManifest({ ...parallelManifest, scoring: { ...time, decimals } })).toEqual([]);
    }
    expect(
      checkManifest({ ...parallelManifest, scoring: { ...time, decimals: 4 as never } }),
    ).toEqual([{ check: "manifest", message: "scoring.decimals(4)는 time에서 1~3" }]);
    expect(
      checkManifest({
        ...parallelManifest,
        scoring: { ...points, metric: "number", decimals: 1 },
      }),
    ).toEqual([{ check: "manifest", message: "scoring.decimals는 metric points·time 전용" }]);
  });

  it("lateMs는 board에서 0~1000 정수만 (SPEC Q122)", () => {
    expect(checkManifest({ ...parallelManifest, kind: "board", lateMs: 300 })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, kind: "board", lateMs: 0 })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, lateMs: 300 })).toEqual([
      { check: "manifest", message: "lateMs는 board 전용" },
    ]);
    for (const bad of [-1, 1001, 0.5]) {
      expect(checkManifest({ ...parallelManifest, kind: "board", lateMs: bad })).toEqual([
        { check: "manifest", message: `lateMs(${bad})는 0~1000 정수` },
      ]);
    }
  });

  it("stageAspect는 9:16·3:4만 (ADR-49)", () => {
    expect(checkManifest({ ...parallelManifest, stageAspect: "3:4" })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, stageAspect: "9:16" })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, stageAspect: "1:1" as unknown as "3:4" })).toEqual([
      { check: "manifest", message: 'stageAspect(1:1)는 "9:16" 또는 "3:4"' },
    ]);
  });

  it("allDoneEndSec는 board·lane에서 0 이상 정수만 (SPEC M5-69)", () => {
    expect(checkManifest({ ...parallelManifest, kind: "board", allDoneEndSec: 5 })).toEqual([]);
    expect(checkManifest({ ...realtimeManifest, kind: "lane", allDoneEndSec: 0 })).toEqual([]);
    expect(checkManifest({ ...parallelManifest, allDoneEndSec: 5 })).toEqual([
      { check: "manifest", message: "allDoneEndSec는 board·lane 전용" },
    ]);
    for (const bad of [-1, 1.5, Number.NaN]) {
      expect(checkManifest({ ...parallelManifest, kind: "board", allDoneEndSec: bad })).toEqual([
        { check: "manifest", message: `allDoneEndSec(${bad})는 0 이상 정수` },
      ]);
    }
  });

  it("players.solo는 min ≥ 3일 때만 (SPEC Q17, M5-63)", () => {
    const solo = (min: number) => ({
      ...parallelManifest,
      players: { min, max: 12, solo: true as const },
    });
    expect(checkManifest(solo(3))).toEqual([]);
    for (const min of [1, 2]) {
      expect(checkManifest(solo(min))).toEqual([
        { check: "manifest", message: `players.solo는 players.min ≥ 3일 때만 (${min})` },
      ]);
    }
  });

  it("modes: 없거나 방·오늘의 도전·[](내림)는 받고, 모르는 값·중복은 거부 (SPEC M10-49)", () => {
    const m = (modes: readonly string[]) => ({
      ...parallelManifest,
      modes: modes as unknown as readonly ("room" | "daily")[],
    });
    for (const ok of [[], ["room"], ["daily", "room"]]) expect(checkManifest(m(ok))).toEqual([]);
    expect(checkManifest(m(["room", "rank"]))).toEqual([
      { check: "manifest", message: "modes에 모르는 값 (room, rank)" },
    ]);
    expect(checkManifest(m(["room", "room"]))).toEqual([
      { check: "manifest", message: "modes에 같은 값이 두 번 (room, room)" },
    ]);
  });

  it('오늘의 도전 전용 게임(modes: ["daily"])은 1명 게임이다 (SPEC M10-49)', () => {
    const dailyOnly = (min: number, max: number) => ({
      ...parallelManifest,
      players: { min, max },
      modes: ["daily"] as const,
    });
    expect(checkManifest(dailyOnly(1, 1))).toEqual([]);
    expect(checkManifest(dailyOnly(1, 12))).toEqual([
      { check: "manifest", message: "오늘의 도전 전용 게임은 players {min: 1, max: 1} (1~12)" },
    ]);
    // 방에도 나오는 게임은 방 인원 범위를 그대로 둔다
    expect(checkManifest({ ...dailyOnly(1, 12), modes: ["room", "daily"] as const })).toEqual([]);
  });
});

describe("roundResultMs (라운드 결과 페이즈 길이, SPEC M5-62)", () => {
  it("공개 시간이 없으면 결과 6초, 있으면 공개 + 6초", () => {
    expect(ROUND_RESULT_MS).toBe(6_000);
    expect(roundResultMs(parallelManifest)).toBe(6_000);
    expect(roundResultMs({ ...parallelManifest, revealSec: 10 })).toBe(16_000);
    expect(roundResultMs(undefined)).toBe(6_000);
  });
});

// ── 더미 각자 진행형: 위로 오르기 (M5-30) ─────────────────

const laneManifest: GameManifest = { ...realtimeManifest, id: "dummy-climb", kind: "lane" };
interface Climb {
  y: number;
}
const goodLane: LaneRules<{ goal: number }, { goal: number }, Climb, StandardInput> = {
  config: (d) => ({ goal: d === "hard" ? 20 : 10 }),
  world: (rng, cfg) => ({ goal: cfg.goal + rng.int(0, 5) }),
  start: () => ({ y: 0 }),
  step: (_w, b, input) => ({ y: b.y + ((input?.move?.y ?? 0) < 0 ? 0.5 : 0) }),
  finished: (w, b) => b.y >= w.goal,
  ranking: (entries) =>
    entries.map((e) => ({ playerId: e.playerId, rank: e.finishedStep ? 1 : 2, value: 0 })),
  encode: (b) => ({ ...b }),
  decode: (d) => ({ y: (d as Climb).y }),
};

describe("checkLaneContract", () => {
  it("정상 게임은 통과", () => {
    expect(checkLaneContract(laneManifest, goodLane)).toEqual([]);
  });

  it("kind가 lane이 아니면 거부", () => {
    expect(checkLaneContract(realtimeManifest, goodLane)[0]?.check).toBe("manifest");
  });

  it("world의 Math.random 사용을 잡는다", () => {
    const rules = { ...goodLane, world: () => ({ goal: Math.floor(Math.random() * 10) }) };
    expect(checkLaneContract(laneManifest, rules)[0]?.check).toBe("forbidden-api");
  });

  it("외부 상태에 의존하는 step을 잡는다 (서버와 브라우저 예측이 어긋난다)", () => {
    let calls = 0;
    const rules = { ...goodLane, step: (_w: unknown, b: Climb) => ({ y: b.y + (calls++ % 3) }) };
    expect(checkLaneContract(laneManifest, rules)[0]?.check).toBe("determinism");
  });

  it("decode가 값을 바꾸면 roundtrip 실패", () => {
    const rules = { ...goodLane, decode: (d: unknown) => ({ y: (d as Climb).y + 1 }) };
    expect(checkLaneContract(laneManifest, rules)[0]?.check).toBe("roundtrip");
  });

  it("step이 받은 몸을 바꾸면 잡는다 (시작 몸을 같이 쓰는 두 번째 실행이 어긋나 determinism으로 잡힌다)", () => {
    const rules = {
      ...goodLane,
      step: (_w: unknown, b: Climb, input: StandardInput | undefined) => {
        b.y += (input?.move?.y ?? 0) < 0 ? 0.5 : 0.25;
        return b;
      },
    };
    expect(checkLaneContract(laneManifest, rules)).not.toEqual([]);
  });

  it("이상한 입력에 던지면 잡는다", () => {
    const rules = {
      ...goodLane,
      step: (_w: unknown, b: Climb, input: StandardInput | undefined) => {
        if (typeof input !== "object" || input === null) throw new Error("bad");
        return goodLane.step({ goal: 0 }, b, input, 50);
      },
    };
    expect(checkLaneContract(laneManifest, rules).length).toBeGreaterThan(0);
  });

  it("ranking에서 참가자가 빠지면 잡는다", () => {
    const rules = { ...goodLane, ranking: () => [] };
    expect(checkLaneContract(laneManifest, rules)[0]?.check).toBe("ranking");
  });

  it("최대 인원(12명)으로 start하다 터지면 잡는다", () => {
    const rules = {
      ...goodLane,
      start: (_w: unknown, slot: { index: number }) => {
        if (slot.index >= 11) throw new Error("자리 부족");
        return { y: 0 };
      },
    };
    expect(checkLaneContract(laneManifest, rules)[0]?.check).toBe("init");
  });
});

// ── 공유 사건 (SPEC M5-50): 칸막이를 부수며 오르기. 부순 걸음에 몸에 broke를 남기고 emit이 사건으로 낸다 ──

interface Gate {
  y: number;
  used: boolean;
  broke?: number;
}
interface GateWorld {
  goal: number;
  walls: number[];
}
const gateManifest: GameManifest = {
  ...laneManifest,
  id: "dummy-gate",
  input: { actions: ["move", "action1"] },
};
const goodGate: LaneRules<null, GateWorld, Gate, StandardInput> = {
  config: () => null,
  world: () => ({ goal: 30, walls: [2, 6] }),
  start: () => ({ y: 0, used: false }),
  step: (w, b, input) => {
    const hit = input?.action1 === true && !b.used && w.walls.includes(b.y + 1);
    const move = (input?.move?.y ?? 0) < 0 && !w.walls.includes(b.y + 1) ? 1 : 0;
    return hit ? { y: b.y + move, used: true, broke: b.y + 1 } : { y: b.y + move, used: b.used };
  },
  finished: (w, b) => b.y >= w.goal,
  ranking: (entries) => entries.map((e) => ({ playerId: e.playerId, rank: 1, value: 0 })),
  encode: (b) => ({ ...b }),
  decode: (d) => ({ ...(d as Gate) }),
  emit: (_w, _before, after) => (after.broke === undefined ? undefined : { cell: after.broke }),
  apply: (w, e) => {
    const cell = (e as { cell?: unknown } | null)?.cell;
    return typeof cell === "number" ? { ...w, walls: w.walls.filter((c) => c !== cell) } : w;
  },
};

describe("checkLaneContract 공유 사건 (SPEC M5-50)", () => {
  it("정상 게임은 통과 (무작위 입력에서 실제로 사건이 생긴다)", () => {
    let emitted = 0;
    const rules = {
      ...goodGate,
      emit: (w: GateWorld, before: Gate, after: Gate) => {
        const e = goodGate.emit!(w, before, after, 0);
        if (e) emitted++;
        return e;
      },
    };
    expect(checkLaneContract(gateManifest, rules)).toEqual([]);
    expect(emitted).toBeGreaterThan(0);
  });

  it("emit·apply 중 하나만 있으면 잡는다", () => {
    const onlyEmit = { ...goodGate, apply: undefined };
    expect(checkLaneContract(gateManifest, onlyEmit)[0]?.check).toBe("events");
  });

  it("apply가 받은 world를 바꾸면 잡는다", () => {
    const rules = {
      ...goodGate,
      apply: (w: GateWorld, e: unknown) => {
        const cell = (e as { cell?: unknown } | null)?.cell;
        if (typeof cell === "number") w.walls = w.walls.filter((c) => c !== cell);
        return w;
      },
    };
    const issues = checkLaneContract(gateManifest, rules);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0]).toMatchObject({ check: "events", message: expect.stringContaining("바꿈") });
  });

  it("이상한 사건에 던지면 잡는다", () => {
    const rules = {
      ...goodGate,
      apply: (w: GateWorld, e: unknown) => {
        const cell = (e as { cell: number }).cell; // null이면 던진다
        return { ...w, walls: w.walls.filter((c) => c !== cell) };
      },
    };
    expect(checkLaneContract(gateManifest, rules)[0]?.check).toBe("events");
  });

  it("사건을 반영하지 않으면 어긋나는 step도 world를 이어 써서 검사한다 (부순 칸막이를 지나간다)", () => {
    // 사건 뒤 world를 쓰지 않으면 칸막이 2에 막혀 끝까지 못 오른다 → 이 검사는 그 반대를 확인한다
    let passed = false;
    const rules = {
      ...goodGate,
      step: (w: GateWorld, b: Gate, input: StandardInput | undefined) => {
        const next = goodGate.step(w, b, input, 50);
        if (next.y > 2) passed = true;
        return next;
      },
    };
    expect(checkLaneContract(gateManifest, rules)).toEqual([]);
    expect(passed).toBe(true);
  });
});

describe("checkLaneContract 닿음 판정 (SPEC M5-104)", () => {
  // 시작 몸이 모두 y 0이라 첫 사람과 둘째 사람은 닿는다
  const touching = {
    ...goodGate,
    // 클라이언트 주장이라 몸 모양을 믿지 않는다
    touch: (_w: GateWorld, a: { id: string; body: Gate }, t: { id: string; body: Gate }) =>
      typeof t.body?.y === "number" && a.body.y === t.body.y ? { from: a.id, to: t.id } : undefined,
  };

  it("정상 touch는 통과하고 실제로 불린다", () => {
    let called = 0;
    const rules = {
      ...touching,
      touch: (...args: Parameters<typeof touching.touch>) => {
        called++;
        return touching.touch(...args);
      },
    };
    expect(checkLaneContract(gateManifest, rules)).toEqual([]);
    expect(called).toBeGreaterThan(0);
  });

  it("apply 없이 touch만 있으면 잡는다", () => {
    const rules = { ...touching, emit: undefined, apply: undefined };
    expect(checkLaneContract(gateManifest, rules)[0]?.check).toBe("events");
  });

  it("같은 두 몸에 다른 결과면 잡는다", () => {
    let n = 0;
    const rules = { ...touching, touch: () => ({ n: n++ }) };
    expect(checkLaneContract(gateManifest, rules)[0]?.check).toBe("determinism");
  });

  it("받은 몸을 바꾸면 잡는다", () => {
    const rules = {
      ...touching,
      touch: (_w: GateWorld, a: { body: Gate }) => {
        a.body.used = true;
        return undefined;
      },
    };
    expect(checkLaneContract(gateManifest, rules)[0]).toMatchObject({
      check: "events",
      message: expect.stringContaining("바꿈"),
    });
  });

  it("이상한 몸에 던지면 잡는다", () => {
    const rules = {
      ...touching,
      touch: (_w: GateWorld, a: { body: Gate }, t: { body: Gate }) =>
        a.body.y === t.body.y ? {} : undefined,
    };
    expect(checkLaneContract(gateManifest, rules)[0]?.check).toBe("events");
  });
});
