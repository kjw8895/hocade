// template-parallel 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 뼈대 규칙: 화면에 나온 숫자를 그대로 입력한다. 문제(Puzzle)·답·config를 이 게임에 맞게 바꾼다.
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type TemplateParallelDifficulty } from "./manifest";

export interface TemplateParallelConfig {
  /** 문제 숫자 범위 (양 끝 포함) */
  min: number;
  max: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { min: 1, max: 9, correct: 1, wrong: -1 },
  hard: { min: 10, max: 99, correct: 1, wrong: -1 },
} as const satisfies Record<TemplateParallelDifficulty, TemplateParallelConfig>;

/** 문제 하나 */
export interface TemplateParallelPuzzle {
  n: number;
}

export const rules = {
  config(difficulty: string): TemplateParallelConfig {
    return CONFIGS[difficulty as TemplateParallelDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 문제 하나. 서버(room/parallelRound.ts)와 클라이언트가 같은 시드의 같은 Rng를
   * 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng, cfg: TemplateParallelConfig): TemplateParallelPuzzle {
    return { n: rng.int(cfg.min, cfg.max) };
  },

  /** 답은 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: TemplateParallelPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === puzzle.n;
  },

  /** 정답 +1, 오답 -1. 내지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: TemplateParallelConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<TemplateParallelConfig, TemplateParallelPuzzle, unknown>;
