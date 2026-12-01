import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, diffOf, type OddTilePlay, rules, UNFINISHED } from "./rules";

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
        // 7×7 범위 안의 칸. 앞 판에서는 범위 밖도 섞인다
        randomMove: (_b, rng) => rng.int(0, 48),
        moves: 200,
      }),
    ).toEqual([]);
  });

  it("난이도 없음·40초·기록이 작은 순, 같으면 같은 순위 (Q95)", () => {
    expect(manifest.difficulties).toEqual(["normal"]);
    expect(manifest.durationSec).toBe(40);
    expect(manifest.scoring).toEqual({ metric: "time", order: "asc", tieBreak: "shared" });
  });
});

describe("odd-tile 판", () => {
  it("같은 시드면 같은 판, 다른 시드면 다른 판", () => {
    expect(rules.board(createRng(1), cfg)).toEqual(board);
    expect(rules.board(createRng(2), cfg)).not.toEqual(board);
  });

  it("12장: 2×2부터 7×7까지 크기마다 2장 (2026-12-01 사용자 결정)", () => {
    expect(board.levels.map((l) => l.size)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]);
  });

  it("밝기 차이는 1판 30에서 12판 7까지 판마다 고르게 줄어든다", () => {
    expect(diffOf(cfg, 0)).toBe(30);
    expect(diffOf(cfg, 11)).toBe(7);
    const diffs = board.levels.map((l) => Math.abs(l.delta));
    expect(diffs[0]).toBe(30);
    expect(diffs[11]).toBe(7);
    for (let k = 1; k < 12; k++) expect(diffs[k - 1]! - diffs[k]!).toBeCloseTo(23 / 11, 10);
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
  it("다른 칸을 누르면 다음 판, 다른 칸이 아니면 틀린 횟수 +1이고 판은 그대로", () => {
    const p1 = rules.move(board, rules.start(), board.levels[0]!.odd, 900);
    expect(p1).toEqual({ solved: 1, wrong: 0, doneAtMs: null });
    const p2 = rules.move(board, p1, wrongOf(p1), 1_200);
    expect(p2).toEqual({ solved: 1, wrong: 1, doneAtMs: null });
  });

  it("12판째를 맞힌 시각을 기록하고, 다 푼 뒤의 수는 받지 않는다", () => {
    const done = solve(12, 14_230);
    expect(done).toEqual({ solved: 12, wrong: 0, doneAtMs: 14_230 });
    expect(rules.move(board, done, 0, 15_000)).toBe(done);
  });

  it("지금 판 범위 밖·정수가 아닌 칸·숫자가 아닌 수는 무시한다 (틀린 횟수도 그대로)", () => {
    const p0 = rules.start(); // 1판은 2×2라 0~3만 받는다
    for (const bad of [-1, 4, 48, 1.5, "0", null, { a: 0 }, Number.NaN]) {
      expect(rules.move(board, p0, bad, 100)).toBe(p0);
    }
    // 7×7 판에서는 48까지 받는다
    const p11 = solve(10);
    expect(rules.move(board, p11, 48, 100)).not.toBe(p11);
  });
});

describe("odd-tile 순위 값", () => {
  it("다 풀었으면 값 = 다 푼 시각 + 틀린 횟수 × 2초 (noRecord 없음, 값이 곧 기록)", () => {
    let p = solve(5, 3_000);
    p = rules.move(board, p, wrongOf(p), 3_100);
    p = rules.move(board, p, wrongOf(p), 3_200);
    p = solve(7, 14_230, p);
    expect(rules.result(board, p, cfg)).toEqual({ value: 14_230 + 2 * 2_000 });
  });

  it("다 못 풀었으면 다 푼 사람 뒤, 많이 푼 순이고 noRecord", () => {
    const nine = rules.result(board, solve(9), cfg);
    const three = rules.result(board, solve(3), cfg);
    const none = rules.result(board, rules.start(), cfg);
    expect(nine).toEqual({ value: UNFINISHED + 3, noRecord: true });
    expect(three).toEqual({ value: UNFINISHED + 9, noRecord: true });
    expect(none).toEqual({ value: UNFINISHED + 12, noRecord: true });
    // 아주 늦게 다 풀고 많이 틀려도 다 못 푼 사람보다 앞이다
    let slow = solve(11, 39_000);
    for (let i = 0; i < 1_000; i++) slow = rules.move(board, slow, wrongOf(slow), 39_500);
    slow = solve(1, 39_999, slow);
    expect(rules.result(board, slow, cfg).value).toBeLessThan(nine.value);
  });
});
