// 글자 말고 색깔 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 색은 번호로만 다룬다: 0 빨강, 1 파랑, 2 노랑. 보통은 0·1, 어려움은 0·1·2를 쓴다.
// 문제는 글자(색 이름)와 칠한 색이고, 답은 칠한 색의 번호다. 버튼 순서·화면 색은 씬이 정한다.
// generate는 앞 문제를 받지 않으므로 같은 문제가 연달아 나올 수 있다 (씬이 전환 효과로 구분, docs/GAMES.md).
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type ColorTrapDifficulty } from "./manifest";

export interface ColorTrapConfig {
  /** 쓰는 색 수 = 버튼 수. 색 번호는 0 ~ colors - 1 */
  colors: number;
  /** 글자와 칠한 색이 같은 문제의 비율 (%) */
  samePct: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

/** 임시값 (SPEC Q96). 색 수는 2026-12-01 사용자 결정 */
export const CONFIGS = {
  normal: { colors: 2, samePct: 25, correct: 1, wrong: -1 },
  hard: { colors: 3, samePct: 25, correct: 1, wrong: -1 },
} as const satisfies Record<ColorTrapDifficulty, ColorTrapConfig>;

/** 문제 하나: 글자가 뜻하는 색과 글자를 칠한 색 (둘 다 색 번호) */
export interface ColorTrapPuzzle {
  word: number;
  ink: number;
}

export const rules = {
  config(difficulty: string): ColorTrapConfig {
    return CONFIGS[difficulty as ColorTrapDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 문제 하나. 글자를 고르고, samePct% 확률로 같은 색, 아니면 다른 색 중 하나로 칠한다.
   * 늘 다르면 2색에서는 "글자의 반대"만 누르면 되므로 같은 문제를 섞는다.
   * 서버(room/parallelRound.ts)와 클라이언트가 같은 시드의 같은 Rng를 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng, cfg: ColorTrapConfig): ColorTrapPuzzle {
    const word = rng.int(0, cfg.colors - 1);
    if (rng.int(0, 99) < cfg.samePct) return { word, ink: word };
    // 글자 색을 뺀 나머지에서 하나: 0 ~ colors - 2를 뽑아 글자 번호 이상이면 하나 민다
    const other = rng.int(0, cfg.colors - 2);
    return { word, ink: other >= word ? other + 1 : other };
  },

  /** 답은 누른 색 번호다. 칠한 색이면 정답. 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: ColorTrapPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === puzzle.ink;
  },

  /** 정답 +1, 오답 -1. 내지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: ColorTrapConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<ColorTrapConfig, ColorTrapPuzzle, unknown>;
