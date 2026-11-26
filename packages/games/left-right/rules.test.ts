import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, type LeftRightPuzzle, rules } from "./rules";

/** 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(seed: number, difficulty: string, count: number): LeftRightPuzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, () => rules.generate(rng, cfg));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("left-right 계약", () => {
  it("A형 계약 테스트를 통과한다", () => {
    expect(checkParallelContract(manifest, rules, { solve: (p) => p.team, puzzles: 50 })).toEqual(
      [],
    );
  });
});

describe("left-right config", () => {
  it("보통은 편 2개(왼쪽·오른쪽), 어려움은 편 3개(아래 추가)", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard"]);
    expect(rules.config("normal")).toEqual({ teams: 2, correct: 1, wrong: -1 });
    expect(rules.config("hard")).toEqual({ teams: 3, correct: 1, wrong: -1 });
  });

  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
    expect(rules.config("")).toEqual(CONFIGS.normal);
  });
});

describe("left-right generate", () => {
  it("같은 시드면 같은 문제열 (서버 채점과 일치해야 한다)", () => {
    expect(puzzles(12345, "normal", 40)).toEqual(puzzles(12345, "normal", 40));
  });

  it("다른 시드면 다른 문제열", () => {
    expect(puzzles(1, "normal", 40)).not.toEqual(puzzles(2, "normal", 40));
  });

  it("보통은 편 번호가 0·1뿐이고, 어려움은 2도 나온다", () => {
    expect(new Set(puzzles(7, "normal", 200).map((p) => p.team))).toEqual(new Set([0, 1]));
    expect(new Set(puzzles(7, "hard", 200).map((p) => p.team))).toEqual(new Set([0, 1, 2]));
  });

  it("편마다 나올 확률이 같다 (200개에서 각 편이 40개 이상)", () => {
    const counts = [0, 0, 0];
    for (const p of puzzles(99, "hard", 200)) counts[p.team]! += 1;
    expect(counts.every((n) => n >= 40)).toBe(true);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(200);
  });
});

describe("left-right check", () => {
  const p: LeftRightPuzzle = { team: 1 };

  it("같은 편 방향이면 정답", () => {
    expect(rules.check(p, 1)).toBe(true);
  });

  it("다른 방향은 오답", () => {
    expect(rules.check(p, 0)).toBe(false);
    expect(rules.check(p, 2)).toBe(false);
  });

  it("범위 밖·숫자가 아닌 답은 오답 (클라이언트 값을 믿지 않는다)", () => {
    for (const bad of ["1", null, undefined, {}, [], NaN, true, -1, 9, 1.5]) {
      expect(rules.check(p, bad)).toBe(false);
    }
  });
});

describe("left-right score", () => {
  const cfg = rules.config("normal");

  it("넘어가지 않은 문제는 세지 않는다 (빈 결과는 0점)", () => {
    expect(rules.score([], cfg)).toBe(0);
  });

  it("정답 +1, 오답 -1이라 총점이 음수가 될 수 있다", () => {
    expect(rules.score(answers([true, true, true]), cfg)).toBe(3);
    expect(rules.score(answers([true, false]), cfg)).toBe(0);
    expect(rules.score(answers([false, false, true]), cfg)).toBe(-1);
  });

  it("어려움도 같은 배점", () => {
    expect(rules.score(answers([true, false]), rules.config("hard"))).toBe(0);
  });
});
