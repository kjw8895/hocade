import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, type GugudanPuzzle, rules } from "./rules";

/** 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(seed: number, difficulty: string, count: number): GugudanPuzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, () => rules.generate(rng, cfg));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("gugudan 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(
      checkParallelContract(manifest, rules, { solve: (p) => p.a * p.b, puzzles: 50 }),
    ).toEqual([]);
  });
});

describe("gugudan config", () => {
  it("난이도는 보통·어려움 둘뿐이고 쉬움은 없다", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard"]);
    expect(manifest.defaultDifficulty).toBe("normal");
  });

  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
    expect(rules.config("")).toEqual(CONFIGS.normal);
  });

  it("보통 1~9, 어려움 1~15", () => {
    expect(rules.config("normal")).toEqual({ min: 1, max: 9, correct: 1, wrong: -1 });
    expect(rules.config("hard")).toEqual({ min: 1, max: 15, correct: 1, wrong: -1 });
  });
});

describe("gugudan generate", () => {
  it("같은 시드면 같은 문제열 (서버 채점과 일치해야 한다)", () => {
    expect(puzzles(12345, "normal", 30)).toEqual(puzzles(12345, "normal", 30));
  });

  it("다른 시드면 다른 문제열", () => {
    expect(puzzles(1, "normal", 30)).not.toEqual(puzzles(2, "normal", 30));
  });

  it("보통은 a·b가 1~9", () => {
    const ps = puzzles(7, "normal", 500);
    expect(Math.min(...ps.map((p) => p.a), ...ps.map((p) => p.b))).toBe(1);
    expect(Math.max(...ps.map((p) => p.a), ...ps.map((p) => p.b))).toBe(9);
  });

  it("어려움은 a·b가 1~15 (답 최대 225)", () => {
    const ps = puzzles(7, "hard", 500);
    expect(Math.min(...ps.map((p) => p.a), ...ps.map((p) => p.b))).toBe(1);
    expect(Math.max(...ps.map((p) => p.a), ...ps.map((p) => p.b))).toBe(15);
    expect(Math.max(...ps.map((p) => p.a * p.b))).toBe(225);
  });
});

describe("gugudan check", () => {
  const p: GugudanPuzzle = { a: 7, b: 8 };

  it("곱이 맞으면 정답", () => {
    expect(rules.check(p, 56)).toBe(true);
  });

  it("틀린 수는 오답", () => {
    expect(rules.check(p, 54)).toBe(false);
    expect(rules.check(p, 0)).toBe(false);
    expect(rules.check(p, -56)).toBe(false);
  });

  it("숫자가 아닌 답은 오답 (클라이언트 값을 믿지 않는다)", () => {
    for (const bad of ["56", null, undefined, {}, [], NaN, true, 56n]) {
      expect(rules.check(p, bad)).toBe(false);
    }
  });
});

describe("gugudan score", () => {
  const cfg = CONFIGS.normal;

  it("답이 없으면 0점", () => {
    expect(rules.score([], cfg)).toBe(0);
  });

  it("정답마다 +1", () => {
    expect(rules.score(answers([true, true, true]), cfg)).toBe(3);
  });

  it("오답만 내면 음수가 된다", () => {
    expect(rules.score(answers([false, false, false]), cfg)).toBe(-3);
  });

  it("정답과 오답이 섞이면 상쇄된다", () => {
    expect(rules.score(answers([true, false, true, true, false]), cfg)).toBe(1);
    expect(rules.score(answers([true, false]), cfg)).toBe(0);
  });

  it("어려움도 같은 배점", () => {
    expect(rules.score(answers([true, false, true]), CONFIGS.hard)).toBe(1);
  });
});
