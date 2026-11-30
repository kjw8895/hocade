// 가위바위보 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
//
// 손 번호는 0 가위, 1 바위, 2 보다. 답안도 낸 손의 번호다.
// 키(← 가위, ↓ 바위, → 보)는 고정이라 편 가르기와 달리 라운드마다 정하는 배치가 없다.
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type RockPaperScissorsDifficulty } from "./manifest";

export interface RockPaperScissorsConfig {
  /** 손마다 색이 다른가. 화면에서만 쓴다 (보통 true, 어려움은 세 손이 같은 색) */
  colored: boolean;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { colored: true, correct: 1, wrong: -1 },
  hard: { colored: false, correct: 1, wrong: -1 },
} as const satisfies Record<RockPaperScissorsDifficulty, RockPaperScissorsConfig>;

/** 손 번호: 0 가위, 1 바위, 2 보 */
export const HANDS = 3;

/** hand를 이기는 손 (가위에는 바위, 바위에는 보, 보에는 가위) */
export const beats = (hand: number) => (hand + 1) % HANDS;

/** 줄 맨 앞의 손 */
export interface RockPaperScissorsPuzzle {
  hand: number;
}

export const rules = {
  config(difficulty: string): RockPaperScissorsConfig {
    return (
      CONFIGS[difficulty as RockPaperScissorsDifficulty] ?? CONFIGS[manifest.defaultDifficulty]
    );
  },

  /**
   * 줄에 설 손 하나. 세 손이 나올 확률이 같다.
   * 서버와 클라이언트가 같은 시드의 같은 Rng를 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng): RockPaperScissorsPuzzle {
    return { hand: rng.int(0, HANDS - 1) };
  },

  /** 답은 낸 손의 번호다. 이기는 손만 정답이고 비기거나 지면 오답. 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: RockPaperScissorsPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === beats(puzzle.hand);
  },

  /** 정답 +1, 오답 -1. 넘어가지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: RockPaperScissorsConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<RockPaperScissorsConfig, RockPaperScissorsPuzzle, unknown>;
