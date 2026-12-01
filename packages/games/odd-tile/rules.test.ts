import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, diffOf, type OddTilePlay, rules } from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board(createRng(1), cfg);
/** 지금 판의 다른 칸이 아닌 칸 */
const wrongOf = (play: OddTilePlay) => (board.levels[play.solved]!.odd === 0 ? 1 : 0);
/** 다른 칸을 n번 맞힌다 (시각은 at) */
const solve = (n: number, at = 0, from = rules.start()) => {
  let p = from;
  for (let k = 0; k < n; k++) p = rules.move(board, p, board.levels[p.solved]!.odd, at);
  return p;
};

describe("odd-tile 계약", () => {
  it("A형 판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        // 8×8 범위 안의 칸. 앞 판에서는 범위 밖도 섞인다
        randomMove: (_b, rng) => rng.int(0, 63),
        moves: 200,
      }),
    ).toEqual([]);
  });

  it("난이도 없음·30초·점수가 높은 순, 같으면 먼저 도달한 순 (Q95, M5-65)", () => {
    expect(manifest.difficulties).toEqual(["normal"]);
    expect(manifest.durationSec).toBe(30);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "earliest" });
  });
});

describe("odd-tile 판", () => {
  it("같은 시드면 같은 판, 다른 시드면 다른 판", () => {
    expect(rules.board(createRng(1), cfg)).toEqual(board);
    expect(rules.board(createRng(2), cfg)).not.toEqual(board);
  });

  it("14장: 2×2부터 8×8까지 크기마다 2장 (2026-12-01 사용자 결정, M5-65)", () => {
    expect(board.levels.map((l) => l.size)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
  });

  it("밝기 차이는 1판 30에서 12판(7×7 둘째) 5까지 고르게, 8×8 두 판은 4·3 (M5-65)", () => {
    expect(diffOf(cfg, 0)).toBe(30);
    expect(diffOf(cfg, 11)).toBe(5);
    expect(diffOf(cfg, 12)).toBe(4);
    expect(diffOf(cfg, 13)).toBe(3);
    const diffs = board.levels.map((l) => Math.abs(l.delta));
    expect(diffs[0]).toBe(30);
    expect(diffs.slice(11)).toEqual([5, 4, 3]);
    for (let k = 1; k < 12; k++) expect(diffs[k - 1]! - diffs[k]!).toBeCloseTo(25 / 11, 10);
    // 판마다 줄어든다 (더 쉬워지는 판이 없다)
    for (let k = 1; k < diffs.length; k++) expect(diffs[k]!).toBeLessThan(diffs[k - 1]!);
  });

  it("여러 시드에서 다른 칸은 판 안, 색상은 220~280°를 빼고, 밝기는 0~100 안, 밝은 쪽·어두운 쪽이 모두 나온다", () => {
    const signs = new Set<number>();
    for (let seed = 0; seed < 200; seed++) {
      for (const l of rules.board(createRng(seed), cfg).levels) {
        expect(l.odd).toBeGreaterThanOrEqual(0);
        expect(l.odd).toBeLessThan(l.size * l.size);
        expect(l.hue >= 0 && l.hue < 360).toBe(true);
        expect(l.hue >= 220 && l.hue < 280).toBe(false);
        expect(l.sat >= 55 && l.sat <= 75).toBe(true);
        expect(l.light + l.delta).toBeGreaterThan(0);
        expect(l.light + l.delta).toBeLessThan(100);
        signs.add(Math.sign(l.delta));
      }
    }
    expect([...signs].sort()).toEqual([-1, 1]);
  });
});

describe("odd-tile 누르기", () => {
  it("다른 칸을 누르면 다음 판, 다른 칸이 아니면 틀린 횟수 +1이고 판은 그대로. 둘 다 누른 시각을 남긴다", () => {
    expect(rules.start()).toEqual({ solved: 0, wrong: 0, doneAtMs: null, atMs: null });
    const p1 = rules.move(board, rules.start(), board.levels[0]!.odd, 900);
    expect(p1).toEqual({ solved: 1, wrong: 0, doneAtMs: null, atMs: 900 });
    const p2 = rules.move(board, p1, wrongOf(p1), 1_200);
    expect(p2).toEqual({ solved: 1, wrong: 1, doneAtMs: null, atMs: 1_200 });
  });

  it("14판째를 맞힌 시각을 기록하고, 다 푼 뒤의 수는 받지 않는다", () => {
    const done = solve(14, 14_230);
    expect(done).toEqual({ solved: 14, wrong: 0, doneAtMs: 14_230, atMs: 14_230 });
    expect(rules.move(board, done, 0, 15_000)).toBe(done);
  });

  it("지금 판 범위 밖·정수가 아닌 칸·숫자가 아닌 수는 무시한다 (틀린 횟수도 그대로)", () => {
    const p0 = rules.start(); // 1판은 2×2라 0~3만 받는다
    for (const bad of [-1, 4, 63, 1.5, "0", null, { a: 0 }, Number.NaN]) {
      expect(rules.move(board, p0, bad, 100)).toBe(p0);
    }
    // 7×7 판에서는 48까지, 8×8 판에서는 63까지 받는다
    const p11 = solve(10);
    expect(rules.move(board, p11, 48, 100)).not.toBe(p11);
    expect(rules.move(board, p11, 49, 100)).toBe(p11);
    const p13 = solve(12);
    expect(rules.move(board, p13, 63, 100)).not.toBe(p13);
    expect(rules.move(board, p13, 64, 100)).toBe(p13);
  });
});

describe("odd-tile 순위 값 (SPEC M5-65)", () => {
  const END = 30_000;

  it("점수 = 푼 판 수 − 틀린 횟수, 같은 점수 비교 시각(atMs)과 기록은 점수가 마지막으로 바뀐 시각", () => {
    let p = solve(5, 3_000);
    p = rules.move(board, p, wrongOf(p), 3_100);
    p = rules.move(board, p, wrongOf(p), 3_200);
    p = solve(7, 14_230, p);
    expect(rules.result(board, p, cfg, END)).toEqual({
      value: 12 - 2,
      atMs: 14_230,
      record: 14_230,
    });
    // 다 풀면 14점, 다 푼 시각
    expect(rules.result(board, solve(14, 21_340), cfg, END)).toEqual({
      value: 14,
      atMs: 21_340,
      record: 21_340,
    });
  });

  it("틀린 것도 점수를 바꾸므로 마지막 틀린 시각이 기준이고, 0 아래로 내려간다", () => {
    let p = solve(1, 2_000);
    for (const at of [2_500, 2_600, 2_700]) p = rules.move(board, p, wrongOf(p), at);
    expect(rules.result(board, p, cfg, END)).toEqual({ value: -2, atMs: 2_700, record: 2_700 });
  });

  it("아무것도 누르지 않으면 0점, 기준 시각은 끝이고 기록이 없다", () => {
    expect(rules.result(board, rules.start(), cfg, END)).toEqual({ value: 0, atMs: END });
  });

  it("같은 점수에 먼저 닿은 사람이 위 (tieBreak earliest)", () => {
    const fast = rules.result(board, solve(9, 10_000), cfg, END);
    const slow = rules.result(board, solve(9, 12_000), cfg, END);
    expect(fast.value).toBe(slow.value);
    expect(fast.atMs!).toBeLessThan(slow.atMs!);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "earliest" });
  });
});
