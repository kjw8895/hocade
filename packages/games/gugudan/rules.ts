// 구구단 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type GugudanDifficulty } from "./manifest";

export interface GugudanConfig {
  /** a·b 모두 이 범위의 정수 (양 끝 포함) */
  min: number;
  max: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (SPEC Q49) */
  wrong: number;
}

export const CONFIGS = {
  normal: { min: 1, max: 9, correct: 1, wrong: -1 },
  hard: { min: 1, max: 15, correct: 1, wrong: -1 },
} as const satisfies Record<GugudanDifficulty, GugudanConfig>;

/** a × b = ? */
export interface GugudanPuzzle {
  a: number;
  b: number;
}

export const rules = {
  config(difficulty: string): GugudanConfig {
    return CONFIGS[difficulty as GugudanDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 문제 하나. 서버(room/parallelRound.ts)와 클라이언트가 같은 시드의 같은 Rng를
   * 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng, cfg: GugudanConfig): GugudanPuzzle {
    return { a: rng.int(cfg.min, cfg.max), b: rng.int(cfg.min, cfg.max) };
  },

  /** 답은 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: GugudanPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === puzzle.a * puzzle.b;
  },

  /** 정답 +1, 오답 -1. 내지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: GugudanConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<GugudanConfig, GugudanPuzzle, unknown>;
