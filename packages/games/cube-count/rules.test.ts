import type { AnswerResult } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkParallelContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  allTopsVisible,
  CONFIGS,
  type CubeCountPuzzle,
  MAX_TRIES,
  rules,
  totalCubes,
  VIEW_DIRS,
} from "./rules";

/** 서버·계약 테스트와 같은 방식: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(seed: number, difficulty: string, count: number): CubeCountPuzzle[] {
  const rng = createRng(seed);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, () => rules.generate(rng, cfg));
}

const answers = (correct: boolean[]): AnswerResult[] =>
  correct.map((c, q) => ({ q, correct: c, atMs: q * 100 }));

describe("cube-count 계약", () => {
  it("문제열형 계약 테스트를 통과한다", () => {
    expect(checkParallelContract(manifest, rules, { solve: totalCubes, puzzles: 50 })).toEqual([]);
  });

  it("제한시간 30초, 점수형 공통 규칙, 숫자 입력", () => {
    expect(manifest.durationSec).toBe(30);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "shared" });
    expect(manifest.input.actions).toEqual(["number"]);
  });
});

describe("cube-count config", () => {
  it("보통 3×3·최대 3층·4~9개, 어려움 4×4·최대 4층·10~18개 (docs/GAMES.md)", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard"]);
    expect(rules.config("normal")).toMatchObject({
      size: 3,
      maxHeight: 3,
      minTotal: 4,
      maxTotal: 9,
    });
    expect(rules.config("hard")).toMatchObject({
      size: 4,
      maxHeight: 4,
      minTotal: 10,
      maxTotal: 18,
    });
  });

  it("모르는 난이도는 기본 난이도로 대체한다", () => {
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });

  it("예비 배치도 격자 크기·높이·개수 범위와 보임 조건을 만족한다", () => {
    for (const cfg of Object.values(CONFIGS)) {
      expect(cfg.fallback).toHaveLength(cfg.size * cfg.size);
      expect(Math.max(...cfg.fallback)).toBeLessThanOrEqual(cfg.maxHeight);
      const total = cfg.fallback.reduce<number>((a, b) => a + b, 0);
      expect(total).toBeGreaterThanOrEqual(cfg.minTotal);
      expect(total).toBeLessThanOrEqual(cfg.maxTotal);
      expect(allTopsVisible(cfg.fallback, cfg.size)).toBe(true);
    }
  });
});

describe("VIEW_DIRS (보임 판정 방향 표, Q55)", () => {
  it("방위각 7.5° + 15°×k, 높이 atan(1/√2)의 계산값과 같다", () => {
    const elev = Math.atan(1 / Math.SQRT2);
    expect(VIEW_DIRS).toHaveLength(24);
    VIEW_DIRS.forEach(([x, y, z], k) => {
      const az = ((7.5 + 15 * k) * Math.PI) / 180;
      expect(x).toBeCloseTo(Math.cos(elev) * Math.cos(az), 12);
      expect(y).toBeCloseTo(Math.cos(elev) * Math.sin(az), 12);
      expect(z).toBeCloseTo(Math.sin(elev), 12);
    });
  });

  it("축과 나란한 성분이 없다 (slab 판정에서 0으로 나누지 않는다)", () => {
    for (const d of VIEW_DIRS) for (const c of d) expect(Math.abs(c)).toBeGreaterThan(0.1);
  });
});

describe("allTopsVisible", () => {
  it("빈 격자, 한 층짜리, 계단은 모두 보인다", () => {
    expect(allTopsVisible([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)).toBe(true);
    expect(allTopsVisible([1, 1, 1, 1, 1, 1, 1, 1, 1], 3)).toBe(true);
    expect(allTopsVisible([3, 2, 1, 2, 2, 1, 1, 1, 0], 3)).toBe(true);
  });

  it("가운데 빈 칸이 사방 높은 기둥에 둘러싸이면 안 보인다", () => {
    expect(allTopsVisible([3, 3, 3, 3, 0, 3, 3, 3, 3], 3)).toBe(false);
  });

  it("한 층 깊이 구멍도 바닥 가운데가 가려지면 안 보인다 (아이소메트릭 높이에서 0.5칸 가면 약 0.35층)", () => {
    expect(allTopsVisible([1, 1, 1, 1, 0, 1, 1, 1, 1], 3)).toBe(false);
  });

  it("구멍 한쪽이 트여 있으면 보인다", () => {
    expect(allTopsVisible([1, 1, 1, 1, 0, 0, 1, 1, 1], 3)).toBe(true);
  });

  it("4×4: 안쪽 바닥이 높은 벽에 갇히면 안 보인다", () => {
    // 가운데 2×2가 비고 둘레 12칸이 4층
    const walled = [4, 4, 4, 4, 4, 0, 0, 4, 4, 0, 0, 4, 4, 4, 4, 4];
    expect(allTopsVisible(walled, 4)).toBe(false);
  });
});

describe("cube-count generate", () => {
  it("같은 시드면 같은 문제열 (서버 채점과 일치해야 한다)", () => {
    expect(puzzles(12345, "hard", 30)).toEqual(puzzles(12345, "hard", 30));
  });

  it("다른 시드면 다른 문제열", () => {
    expect(puzzles(1, "normal", 20)).not.toEqual(puzzles(2, "normal", 20));
  });

  it.each(["normal", "hard"] as const)(
    "%s: 1000문제 모두 격자·높이·개수 범위 안이고 모든 윗면이 보인다",
    (difficulty) => {
      const cfg = CONFIGS[difficulty];
      const all = puzzles(777, difficulty, 1000);
      const totals = new Set<number>();
      for (const p of all) {
        expect(p.size).toBe(cfg.size);
        expect(p.heights).toHaveLength(cfg.size * cfg.size);
        expect(Math.max(...p.heights)).toBeLessThanOrEqual(cfg.maxHeight);
        expect(Math.min(...p.heights)).toBeGreaterThanOrEqual(0);
        const total = totalCubes(p);
        expect(total).toBeGreaterThanOrEqual(cfg.minTotal);
        expect(total).toBeLessThanOrEqual(cfg.maxTotal);
        expect(allTopsVisible(p.heights, p.size)).toBe(true);
        expect(Number.isInteger(p.startDeg) && p.startDeg >= 0 && p.startDeg < 360).toBe(true);
        totals.add(total);
      }
      // 범위의 모든 개수가 한 번 이상 나온다 (총 개수를 먼저 고르므로 고르게 나온다)
      expect(totals.size).toBe(cfg.maxTotal - cfg.minTotal + 1);
    },
  );

  it.each(["normal", "hard"] as const)(
    "%s: 1000문제 중 예비 배치로 떨어지는 문제가 없다 (MAX_TRIES 안에 찾는다)",
    (difficulty) => {
      const fallback = CONFIGS[difficulty].fallback.join(",");
      const used = puzzles(4242, difficulty, 1000).filter(
        (p) => p.heights.join(",") === fallback,
      ).length;
      // 무작위로 같은 배치가 나올 수도 있으니 0이 아니라 아주 드문지로 본다
      expect(used).toBeLessThanOrEqual(2);
      expect(MAX_TRIES).toBeGreaterThan(0);
    },
  );
});

describe("cube-count check", () => {
  const p: CubeCountPuzzle = { size: 3, heights: [2, 1, 0, 1, 1, 0, 1, 0, 0], startDeg: 0 };

  it("총 개수와 같으면 정답", () => {
    expect(rules.check(p, 6)).toBe(true);
  });

  it("다른 수는 오답", () => {
    expect(rules.check(p, 5)).toBe(false);
    expect(rules.check(p, 7)).toBe(false);
  });

  it("0~99 정수가 아닌 답은 오답 (클라이언트 값을 믿지 않는다)", () => {
    for (const bad of ["6", 6.0001, -6, 100, NaN, null, undefined, {}, [6], true]) {
      expect(rules.check(p, bad)).toBe(false);
    }
  });
});

describe("cube-count score", () => {
  const cfg = rules.config("normal");

  it("넘어가지 않은 문제는 세지 않는다 (빈 결과는 0점)", () => {
    expect(rules.score([], cfg)).toBe(0);
  });

  it("정답 +1, 오답 -1이라 총점이 음수가 될 수 있다", () => {
    expect(rules.score(answers([true, true, false]), cfg)).toBe(1);
    expect(rules.score(answers([false, false, true]), cfg)).toBe(-1);
  });
});
