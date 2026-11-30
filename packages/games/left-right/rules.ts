// 편 가르기 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
//
// 규칙은 **방향과 그 방향 안의 자리**만 다룬다. 방향은 0 왼쪽, 1 오른쪽이고 답안도 누른 방향의 번호다.
// 보통은 방향마다 편이 하나(자리 0), 어려움은 둘(자리 0·1)이라 어려움은 편 4개가 좌 2·우 2로 선다.
// 어느 색·포즈의 편이 어느 자리에 서는지는 화면에만 걸린 문제라 씬이 라운드 시드로 정한다
// (ParallelRules에는 라운드 단위 초기화 훅이 없다 — ARCHITECTURE ADR-16).
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type LeftRightDifficulty } from "./manifest";

/** 방향 수: 0 왼쪽, 1 오른쪽 */
export const SIDES = 2;

export interface LeftRightConfig {
  /** 방향마다 서는 편 수. 보통 1(편 2개), 어려움 2(편 4개) */
  perSide: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { perSide: 1, correct: 1, wrong: -1 },
  hard: { perSide: 2, correct: 1, wrong: -1 },
} as const satisfies Record<LeftRightDifficulty, LeftRightConfig>;

/** 줄 맨 앞 캐릭터의 편이 서 있는 곳: 방향(side)과 그 방향 안의 자리(slot) */
export interface LeftRightPuzzle {
  side: number;
  slot: number;
}

export const rules = {
  config(difficulty: string): LeftRightConfig {
    return CONFIGS[difficulty as LeftRightDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 줄에 설 캐릭터 하나. 방향·자리를 차례로 뽑아 편마다 나올 확률이 같다.
   * 서버와 클라이언트가 같은 시드의 같은 Rng를 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng, cfg: LeftRightConfig): LeftRightPuzzle {
    const side = rng.int(0, SIDES - 1);
    const slot = rng.int(0, cfg.perSide - 1);
    return { side, slot };
  },

  /** 답은 누른 방향의 번호다 (자리와 상관없이 같은 방향이면 정답). 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: LeftRightPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === puzzle.side;
  },

  /** 정답 +1, 오답 -1. 넘어가지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: LeftRightConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<LeftRightConfig, LeftRightPuzzle, unknown>;
