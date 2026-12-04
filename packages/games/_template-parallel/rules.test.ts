import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, rules, type TemplateParallelPuzzle } from "./rules";

/** 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(seed: number, difficulty: string, count: number): TemplateParallelPuzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, () => rules.generate(rng, cfg));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("template-parallel 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(checkParallelContract(manifest, rules, { solve: (p) => p.n, puzzles: 50 })).toEqual([]);
  });
});

describe("template-parallel 규칙", () => {
  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });

  it("같은 시드면 같은 문제열, 난이도마다 범위 안", () => {
    expect(puzzles(1, "normal", 30)).toEqual(puzzles(1, "normal", 30));
    for (const p of puzzles(1, "hard", 100)) {
      expect(p.n).toBeGreaterThanOrEqual(CONFIGS.hard.min);
      expect(p.n).toBeLessThanOrEqual(CONFIGS.hard.max);
    }
  });

  it("숫자가 아닌 답은 오답 (클라이언트 값을 믿지 않는다)", () => {
    expect(rules.check({ n: 5 }, 5)).toBe(true);
    for (const bad of ["5", 4, null, undefined, {}]) expect(rules.check({ n: 5 }, bad)).toBe(false);
  });

  it("정답 +1, 오답 -1", () => {
    expect(rules.score([], CONFIGS.normal)).toBe(0);
    expect(rules.score(answers([true, false, false]), CONFIGS.normal)).toBe(-1);
  });
});
