// 문제열형 로컬 루프: 서버 room/parallelRound.ts와 같은 문제열·같은 수락 규칙인지 고정한다.
import type { GameManifest, ParallelRules, RankEntry } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { games } from "@hocade/games";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalParallelLoop } from "./localParallelLoop";

const gugudan = games.gugudan;
const manifest = gugudan.manifest;
const rules = gugudan.rules as ParallelRules<unknown, { a: number; b: number }, unknown>;

const SEED = 4242;
const ME = "p0";

/**
 * 서버 test/parallelRound.test.ts의 clientPuzzles와 같은 계약:
 * 시드 하나로 만든 Rng를 0번부터 차례로 이어 쓴다 (ARCHITECTURE §7)
 */
function clientPuzzles(seed: number, difficulty: string, count: number) {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

function setup(difficulty = "normal") {
  const ended: RankEntry[][] = [];
  const loop = createLocalParallelLoop({
    manifest,
    rules,
    difficulty,
    seed: SEED,
    me: ME,
    onEnd: (ranking) => ended.push(ranking),
  });
  return { loop, ended };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createLocalParallelLoop", () => {
  it("서버와 같은 문제열로 채점한다", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 5);
    loop.start();

    puzzles.forEach((p, q) => loop.net.send({ q, a: p.a * p.b }));

    expect(loop.peek().results.map((r) => r.correct)).toEqual([true, true, true, true, true]);
    expect(loop.peek().score).toBe(5);
  });

  it("오답은 -1점이라 총점이 음수가 될 수 있다", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 3);
    loop.start();

    puzzles.forEach((p, q) => loop.net.send({ q, a: p.a * p.b + 1 }));

    expect(loop.peek().results.map((r) => r.correct)).toEqual([false, false, false]);
    expect(loop.peek().score).toBe(-3);
  });

  it("문제당 한 번, 순서대로만 받는다 (Q46)", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 4);
    loop.start();

    loop.net.send({ q: 1, a: puzzles[1]!.a * puzzles[1]!.b }); // 건너뛰기 → 무시
    expect(loop.peek().q).toBe(0);

    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });
    expect(loop.peek().q).toBe(1);

    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b }); // 재제출 → 무시
    expect(loop.peek().q).toBe(1);
  });

  it("q가 숫자가 아니거나 모양이 이상한 메시지는 무시한다", () => {
    const { loop } = setup();
    loop.start();

    for (const bad of [{}, { q: "0", a: 1 }, { q: null }, null, undefined, 7, "answer"]) {
      loop.net.send(bad);
    }
    expect(loop.peek().q).toBe(0);
  });

  it("start 전에 보낸 답은 받지 않는다", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 1);

    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });

    expect(loop.peek().q).toBe(0);
    expect(loop.peek().endsAt).toBeNull();
  });

  it("제한시간이 끝나면 onEnd로 점수를 내고 그 뒤 답은 받지 않는다", () => {
    const { loop, ended } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 3);
    loop.start();
    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });

    vi.advanceTimersByTime(manifest.durationSec * 1000);

    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 1 }]]);
    expect(loop.peek().over).toBe(true);

    loop.net.send({ q: 1, a: puzzles[1]!.a * puzzles[1]!.b });
    expect(loop.peek().q).toBe(1);
  });

  it("제한시간 직전 답은 받고, 지난 뒤는 받지 않는다", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 2);
    loop.start();

    vi.advanceTimersByTime(manifest.durationSec * 1000 - 1);
    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });
    expect(loop.peek().q).toBe(1);
  });

  it("atMs는 플레이 시작 기준 제출 시각", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 2);
    loop.start();

    vi.advanceTimersByTime(1500);
    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });

    expect(loop.peek().results[0]!.atMs).toBe(1500);
  });

  it("난이도에 따라 문제 범위가 달라진다", () => {
    const { loop } = setup("hard");
    // hard 문제열로 풀면 정답, normal 문제열로 풀면 어긋난다
    const hard = clientPuzzles(SEED, "hard", 3);
    loop.start();
    hard.forEach((p, q) => loop.net.send({ q, a: p.a * p.b }));

    expect(loop.peek().score).toBe(3);
    expect(hard).not.toEqual(clientPuzzles(SEED, "normal", 3));
  });

  it("onSnapshot은 구독 즉시 현재 진행을 주고, 해제하면 더 오지 않는다", () => {
    const { loop } = setup();
    const puzzles = clientPuzzles(SEED, "normal", 2);
    loop.start();
    const seen: unknown[] = [];

    const off = loop.net.onSnapshot((s) => seen.push(s));
    expect(seen).toEqual([{ q: 0 }]);

    loop.net.send({ q: 0, a: puzzles[0]!.a * puzzles[0]!.b });
    expect(seen).toEqual([{ q: 0 }, { q: 1 }]);

    off();
    loop.net.send({ q: 1, a: puzzles[1]!.a * puzzles[1]!.b });
    expect(seen).toEqual([{ q: 0 }, { q: 1 }]);
  });

  it("stop하면 제한시간 타이머가 돌지 않는다", () => {
    const { loop, ended } = setup();
    loop.start();
    loop.stop();

    vi.advanceTimersByTime(manifest.durationSec * 1000 * 2);

    expect(ended).toEqual([]);
  });

  it("check가 던지는 게임이면 오답으로 센다", () => {
    const throwing = {
      config: () => ({}),
      generate: () => ({}),
      check: () => {
        throw new Error("깨진 규칙");
      },
      score: (results: readonly { correct: boolean }[]) => results.filter((r) => r.correct).length,
    } satisfies ParallelRules<object, object, unknown>;
    const dummy = { ...manifest, id: "throwing" } satisfies GameManifest;

    const loop = createLocalParallelLoop({
      manifest: dummy,
      rules: throwing,
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: () => {},
    });
    loop.start();
    loop.net.send({ q: 0, a: 1 });

    expect(loop.peek().results).toEqual([{ q: 0, correct: false, atMs: 0 }]);
  });

  it("value·record 훅: 서버처럼 답의 숫자를 value로 싣고, 끝나면 순위에 record를 싣는다", () => {
    const valued = {
      config: () => ({}),
      generate: () => ({}),
      check: () => true,
      value: (_p: object, a: unknown) => (typeof a === "number" ? a : undefined),
      score: (results: readonly { value?: number }[]) => results[0]?.value ?? 10_000,
      record: (results: readonly { value?: number }[]) => results[0]?.value,
    } satisfies ParallelRules<object, object, unknown>;
    const ended: RankEntry[][] = [];
    const loop = createLocalParallelLoop({
      manifest: { ...manifest, id: "valued" },
      rules: valued,
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    loop.net.send({ q: 0, a: 9770 });
    loop.net.send({ q: 1, a: "x" }); // 숫자가 아니면 value 없음

    expect(loop.peek().results).toEqual([
      { q: 0, correct: true, atMs: 0, value: 9770 },
      { q: 1, correct: true, atMs: 0 },
    ]);
    expect("value" in loop.peek().results[1]!).toBe(false);
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 9770, record: 9770 }]]);
  });

  it("eliminated 훅: 서버처럼 탈락이면 순위에 eliminated를 싣는다 (M10-26)", () => {
    const out = {
      config: () => ({}),
      generate: () => ({}),
      check: () => true,
      score: () => 0,
      eliminated: () => true,
    } satisfies ParallelRules<object, object, unknown>;
    const ended: RankEntry[][] = [];
    const loop = createLocalParallelLoop({
      manifest: { ...manifest, id: "out" },
      rules: out,
      difficulty: "normal",
      seed: SEED,
      me: ME,
      onEnd: (r) => ended.push(r),
    });
    loop.start();
    vi.advanceTimersByTime(manifest.durationSec * 1000);
    expect(ended).toEqual([[{ playerId: ME, rank: 1, value: 0, eliminated: true }]]);
  });
});
