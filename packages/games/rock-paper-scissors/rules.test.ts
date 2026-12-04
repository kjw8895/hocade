import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { beats, CONFIGS, type RockPaperScissorsPuzzle, rules } from "./rules";

/**
 * 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다.
 * 손은 난이도와 상관없이 같은 방식으로 나오므로 generate는 config를 받지 않는다
 */
function puzzles(seed: number, count: number): RockPaperScissorsPuzzle[] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rules.generate(rng));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("rock-paper-scissors 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(
      checkParallelContract(manifest, rules, { solve: (p) => beats(p.hand), puzzles: 50 }),
    ).toEqual([]);
  });
});

describe("rock-paper-scissors config", () => {
  it("보통은 손마다 색이 다르고, 어려움은 세 손이 같은 색. 배점은 같다", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard"]);
    expect(rules.config("normal")).toEqual({ colored: true, correct: 1, wrong: -1 });
    expect(rules.config("hard")).toEqual({ colored: false, correct: 1, wrong: -1 });
  });

  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
    expect(rules.config("")).toEqual(CONFIGS.normal);
  });
});

describe("rock-paper-scissors beats", () => {
  it("가위(0)에는 바위(1), 바위(1)에는 보(2), 보(2)에는 가위(0)", () => {
    expect([0, 1, 2].map(beats)).toEqual([1, 2, 0]);
  });
});

describe("rock-paper-scissors generate", () => {
  it("같은 시드면 같은 문제열 (서버 채점과 일치해야 한다)", () => {
    expect(puzzles(12345, 40)).toEqual(puzzles(12345, 40));
  });

  it("다른 시드면 다른 문제열", () => {
    expect(puzzles(1, 40)).not.toEqual(puzzles(2, 40));
  });

  it("손 번호는 0·1·2이고 세 손이 모두 나온다", () => {
    expect(new Set(puzzles(7, 200).map((p) => p.hand))).toEqual(new Set([0, 1, 2]));
  });

  it("세 손이 나올 확률이 같다 (200개에서 각 손이 40개 이상)", () => {
    const counts = [0, 0, 0];
    for (const p of puzzles(99, 200)) counts[p.hand]! += 1;
    expect(counts.every((n) => n >= 40)).toBe(true);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(200);
  });
});

describe("rock-paper-scissors check", () => {
  it("이기는 손만 정답", () => {
    expect(rules.check({ hand: 0 }, 1)).toBe(true);
    expect(rules.check({ hand: 1 }, 2)).toBe(true);
    expect(rules.check({ hand: 2 }, 0)).toBe(true);
  });

  it("비기는 손은 오답", () => {
    for (const hand of [0, 1, 2]) expect(rules.check({ hand }, hand)).toBe(false);
  });

  it("지는 손은 오답", () => {
    expect(rules.check({ hand: 0 }, 2)).toBe(false);
    expect(rules.check({ hand: 1 }, 0)).toBe(false);
    expect(rules.check({ hand: 2 }, 1)).toBe(false);
  });

  it("범위 밖·숫자가 아닌 답은 오답 (클라이언트 값을 믿지 않는다)", () => {
    const p: RockPaperScissorsPuzzle = { hand: 0 };
    for (const bad of ["1", null, undefined, {}, [], NaN, true, -1, 3, 4, 1.5]) {
      expect(rules.check(p, bad)).toBe(false);
    }
  });
});

describe("rock-paper-scissors score", () => {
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
