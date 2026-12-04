import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, rules, type ColorTrapPuzzle } from "./rules";

/** 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(seed: number, difficulty: string, count: number): ColorTrapPuzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, () => rules.generate(rng, cfg));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("color-trap 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(checkParallelContract(manifest, rules, { solve: (p) => p.ink, puzzles: 50 })).toEqual(
      [],
    );
  });

  it("보통·어려움, 20초, 점수형 공통 규칙, 방향키 입력", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard"]);
    expect(manifest.durationSec).toBe(20);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "shared" });
    expect(manifest.input.actions).toEqual(["direction"]);
  });
});

describe("color-trap 문제", () => {
  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });

  it("같은 시드면 같은 문제열, 다른 시드면 다른 문제열", () => {
    expect(puzzles(1, "normal", 30)).toEqual(puzzles(1, "normal", 30));
    expect(puzzles(2, "normal", 30)).not.toEqual(puzzles(1, "normal", 30));
  });

  it("보통은 빨강·파랑(0·1)만, 어려움은 노랑(2)까지 모두 글자와 색으로 나온다", () => {
    for (const [difficulty, colors] of [
      ["normal", [0, 1]],
      ["hard", [0, 1, 2]],
    ] as const) {
      const ps = puzzles(7, difficulty, 2_000);
      expect([...new Set(ps.map((p) => p.word))].sort()).toEqual(colors);
      expect([...new Set(ps.map((p) => p.ink))].sort()).toEqual(colors);
    }
  });

  it("글자와 색이 같은 문제는 약 25%이고, 다른 문제는 글자 색을 뺀 색이 고르게 나온다", () => {
    for (const difficulty of ["normal", "hard"]) {
      const ps = puzzles(11, difficulty, 20_000);
      const same = ps.filter((p) => p.word === p.ink).length / ps.length;
      expect(same).toBeGreaterThan(0.23);
      expect(same).toBeLessThan(0.27);
    }
    // 어려움에서 빨강 글자를 다른 색으로 칠할 때 파랑·노랑이 반반
    const redWord = puzzles(13, "hard", 30_000).filter((p) => p.word === 0 && p.ink !== 0);
    const blue = redWord.filter((p) => p.ink === 1).length / redWord.length;
    expect(blue).toBeGreaterThan(0.46);
    expect(blue).toBeLessThan(0.54);
  });
});

describe("color-trap 채점", () => {
  const trap: ColorTrapPuzzle = { word: 0, ink: 1 }; // 파랑으로 칠한 "빨강"

  it("칠한 색이면 정답, 글자 뜻의 색이면 오답", () => {
    expect(rules.check(trap, 1)).toBe(true);
    expect(rules.check(trap, 0)).toBe(false);
  });

  it("숫자가 아니거나 범위 밖인 답은 정답이 아니다", () => {
    for (const bad of ["1", null, undefined, 1.5, -1, 3, { a: 1 }]) {
      expect(rules.check(trap, bad)).toBe(false);
    }
  });

  it("정답 +1, 오답 -1, 0보다 작아질 수 있다", () => {
    const cfg = CONFIGS.normal;
    expect(rules.score(answers([true, true, false]), cfg)).toBe(1);
    expect(rules.score(answers([false, false, true]), cfg)).toBe(-1);
    expect(rules.score([], cfg)).toBe(0);
  });
});
