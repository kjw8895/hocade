// 큐브세기 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
//
// 문제는 높이맵이다: 정사각형 격자의 칸마다 바닥부터 빈틈없이 큐브를 쌓는다 (떠 있는 큐브·빈 속 없음).
// "모든 칸의 윗면(빈 칸은 바닥)이 한 바퀴 도는 동안 한 번은 보인다"를 만족하는 배치만 쓴다 —
// 한 번도 보이지 않는 칸이 있으면 그 칸의 높이를 알 수 없어 정답이 둘 이상이 된다.
//
// 이 판정은 서버와 모든 브라우저에서 **비트 단위로 같아야** 한다. 판정이 갈리면 다시 뽑는 횟수가 달라져
// 문제열이 어긋나고 채점이 틀린다. 그래서 Math.sin·cos(엔진마다 끝자리가 다를 수 있다)를 쓰지 않고,
// 보는 방향을 숫자 상수 표(VIEW_DIRS)로 박아 사칙연산과 비교만 쓴다 (ARCHITECTURE ADR-20, SPEC Q55).
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type CubeCountDifficulty } from "./manifest";

export interface CubeCountConfig {
  /** 격자 한 변의 칸 수 */
  size: number;
  /** 한 칸에 쌓는 최대 높이 */
  maxHeight: number;
  /** 큐브 총 개수 범위 (양 끝 포함) */
  minTotal: number;
  maxTotal: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
  /**
   * 조건을 만족하는 배치를 MAX_TRIES 안에 못 찾을 때 쓰는 배치 (행 우선, 테스트로 조건 만족을 고정한다).
   * 바깥쪽으로 낮아지는 계단이라 모든 윗면이 보인다
   */
  fallback: readonly number[];
}

// docs/GAMES.md 표 (모두 임시값)
export const CONFIGS = {
  normal: {
    size: 3,
    maxHeight: 3,
    minTotal: 4,
    maxTotal: 9,
    correct: 1,
    wrong: -1,
    // 합 6
    fallback: [2, 1, 0, 1, 1, 0, 1, 0, 0],
  },
  hard: {
    size: 4,
    maxHeight: 4,
    minTotal: 10,
    maxTotal: 18,
    correct: 1,
    wrong: -1,
    // 합 13
    fallback: [3, 2, 1, 0, 2, 2, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0],
  },
} as const satisfies Record<CubeCountDifficulty, CubeCountConfig>;

/** 문제 하나: 높이맵과 도는 시작 각도 */
export interface CubeCountPuzzle {
  size: number;
  /** 칸별 높이, 행 우선 (index = y × size + x) */
  heights: number[];
  /** 문제마다 시드로 정한 시작 각도 (도, 0~359). 모두에게 같다 */
  startDeg: number;
}

/** 답으로 받는 가장 큰 수 (docs/GAMES.md "답은 0~99의 정수만") */
export const MAX_ANSWER = 99;

/** 조건을 만족하는 배치를 찾을 때까지 다시 뽑는 최대 횟수. 넘으면 예비 배치를 쓴다 */
export const MAX_TRIES = 50;

/**
 * 보임 판정에 쓰는 보는 방향 24개 (SPEC Q55, 임시값).
 * 방위각 7.5° + 15°×k (축과 나란한 방향을 피한다), 올려다보는 높이는 아이소메트릭(atan(1/√2) ≈ 35.26°).
 * [cos(높이)·cos(방위), cos(높이)·sin(방위), sin(높이)]를 상수로 박았다 — 엔진 간 결정성 (위 머리말).
 * 표가 계산값과 맞는지는 rules.test.ts가 확인한다
 */
export const VIEW_DIRS: readonly (readonly [number, number, number])[] = [
  [0.809511339490079, 0.106574189669187, 0.577350269189626],
  [0.754344479484572, 0.312459714103782, 0.577350269189626],
  [0.647770289815384, 0.497051625386297, 0.577350269189626],
  [0.497051625386297, 0.647770289815384, 0.577350269189626],
  [0.312459714103783, 0.754344479484572, 0.577350269189626],
  [0.106574189669187, 0.809511339490079, 0.577350269189626],
  [-0.106574189669187, 0.80951133949008, 0.577350269189626],
  [-0.312459714103782, 0.754344479484572, 0.577350269189626],
  [-0.497051625386297, 0.647770289815384, 0.577350269189626],
  [-0.647770289815384, 0.497051625386297, 0.577350269189626],
  [-0.754344479484572, 0.312459714103783, 0.577350269189626],
  [-0.809511339490079, 0.106574189669187, 0.577350269189626],
  [-0.80951133949008, -0.106574189669187, 0.577350269189626],
  [-0.754344479484572, -0.312459714103782, 0.577350269189626],
  [-0.647770289815384, -0.497051625386297, 0.577350269189626],
  [-0.497051625386297, -0.647770289815384, 0.577350269189626],
  [-0.312459714103782, -0.754344479484572, 0.577350269189626],
  [-0.106574189669187, -0.809511339490079, 0.577350269189626],
  [0.106574189669188, -0.809511339490079, 0.577350269189626],
  [0.312459714103783, -0.754344479484571, 0.577350269189626],
  [0.497051625386297, -0.647770289815384, 0.577350269189626],
  [0.647770289815384, -0.497051625386297, 0.577350269189626],
  [0.754344479484572, -0.312459714103782, 0.577350269189626],
  [0.809511339490079, -0.106574189669187, 0.577350269189626],
];

/**
 * 반직선 P + t·d (t > 0)가 상자 [x0,x1]×[y0,y1]×[z0,z1]을 지나는지 (slab 방식).
 * d의 세 성분은 0이 아니다 (VIEW_DIRS가 축과 나란하지 않다). 모서리를 스치기만 하면 지나지 않은 것으로 본다
 */
function rayHitsBox(
  p: readonly [number, number, number],
  d: readonly [number, number, number],
  lo: readonly [number, number, number],
  hi: readonly [number, number, number],
): boolean {
  let enter = Number.NEGATIVE_INFINITY;
  let exit = Number.POSITIVE_INFINITY;
  for (let a = 0; a < 3; a++) {
    const t0 = (lo[a]! - p[a]!) / d[a]!;
    const t1 = (hi[a]! - p[a]!) / d[a]!;
    enter = Math.max(enter, Math.min(t0, t1));
    exit = Math.min(exit, Math.max(t0, t1));
  }
  return enter < exit && exit > 0;
}

/**
 * 모든 칸의 윗면 가운데 점(빈 칸은 바닥 가운데)이 VIEW_DIRS 중 적어도 한 방향에서
 * 다른 기둥에 막히지 않고 보이는지 (SPEC Q55 기본안)
 */
export function allTopsVisible(heights: readonly number[], size: number): boolean {
  const boxes: { lo: [number, number, number]; hi: [number, number, number]; i: number }[] = [];
  heights.forEach((h, i) => {
    if (h > 0) {
      const x = i % size;
      const y = (i - x) / size;
      boxes.push({ lo: [x, y, 0], hi: [x + 1, y + 1, h], i });
    }
  });
  return heights.every((h, i) => {
    const x = i % size;
    const y = (i - x) / size;
    const p: [number, number, number] = [x + 0.5, y + 0.5, h];
    return VIEW_DIRS.some((d) => boxes.every((b) => b.i === i || !rayHitsBox(p, d, b.lo, b.hi)));
  });
}

/** 큐브 총 개수 = 정답 */
export function totalCubes(puzzle: CubeCountPuzzle): number {
  return puzzle.heights.reduce((sum, h) => sum + h, 0);
}

/** 총 개수를 먼저 정하고, 큐브를 하나씩 아직 다 차지 않은 칸 중 무작위 칸에 쌓는다 */
function randomHeights(rng: Rng, cfg: CubeCountConfig): number[] {
  const heights = new Array<number>(cfg.size * cfg.size).fill(0);
  const total = rng.int(cfg.minTotal, cfg.maxTotal);
  for (let n = 0; n < total; n++) {
    const open: number[] = [];
    heights.forEach((h, i) => {
      if (h < cfg.maxHeight) open.push(i);
    });
    heights[open[rng.int(0, open.length - 1)]!]! += 1;
  }
  return heights;
}

export const rules = {
  config(difficulty: string): CubeCountConfig {
    return CONFIGS[difficulty as CubeCountDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 문제 하나. 서버(room/parallelRound.ts)와 클라이언트가 같은 시드의 같은 Rng를
   * 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다. 다시 뽑는 횟수도 rng 소비에 들어가므로
   * allTopsVisible은 어디서나 같은 답을 내야 한다 (위 머리말)
   */
  generate(rng: Rng, cfg: CubeCountConfig): CubeCountPuzzle {
    let heights: number[] | null = null;
    for (let tries = 0; tries < MAX_TRIES && heights === null; tries++) {
      const candidate = randomHeights(rng, cfg);
      if (allTopsVisible(candidate, cfg.size)) heights = candidate;
    }
    heights ??= [...cfg.fallback];
    return { size: cfg.size, heights, startDeg: rng.int(0, 359) };
  },

  /** 답은 클라이언트가 보낸 값이라 모양을 믿지 않는다. 0~99 정수만 받는다 */
  check(puzzle: CubeCountPuzzle, answer: unknown): boolean {
    return (
      typeof answer === "number" &&
      Number.isInteger(answer) &&
      answer >= 0 &&
      answer <= MAX_ANSWER &&
      answer === totalCubes(puzzle)
    );
  },

  /** 정답 +1, 오답 -1. 내지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: CubeCountConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<CubeCountConfig, CubeCountPuzzle, unknown>;
