// 편 가르기 규칙 (docs/GAMES.md). 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다.
//
// 규칙은 **편 번호**만 다룬다. 편 i는 방향 i에 선다 (0 왼쪽, 1 오른쪽, 2 아래).
// 어느 색·포즈의 편이 어느 방향에 서는지는 화면에만 걸린 문제라 씬이 라운드 시드로 정한다
// (ParallelRules에는 라운드 단위 초기화 훅이 없다 — ARCHITECTURE ADR).
import type { AnswerResult, ParallelRules, Rng } from "@hocade/shared";
import { manifest, type LeftRightDifficulty } from "./manifest";

export interface LeftRightConfig {
  /** 편 수. 2면 왼쪽·오른쪽, 3이면 아래까지 */
  teams: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { teams: 2, correct: 1, wrong: -1 },
  hard: { teams: 3, correct: 1, wrong: -1 },
} as const satisfies Record<LeftRightDifficulty, LeftRightConfig>;

/** 줄 맨 앞 캐릭터의 편 */
export interface LeftRightPuzzle {
  team: number;
}

export const rules = {
  config(difficulty: string): LeftRightConfig {
    return CONFIGS[difficulty as LeftRightDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 줄에 설 캐릭터 하나. 편마다 나올 확률이 같다.
   * 서버와 클라이언트가 같은 시드의 같은 Rng를 0번부터 차례로 넘겨 호출하므로 index는 쓰지 않는다
   */
  generate(rng: Rng, cfg: LeftRightConfig): LeftRightPuzzle {
    return { team: rng.int(0, cfg.teams - 1) };
  },

  /** 답은 누른 방향의 번호다. 클라이언트가 보낸 값이라 모양을 믿지 않는다 */
  check(puzzle: LeftRightPuzzle, answer: unknown): boolean {
    return typeof answer === "number" && answer === puzzle.team;
  },

  /** 정답 +1, 오답 -1. 넘어가지 않은 문제는 세지 않는다 */
  score(results: readonly AnswerResult[], cfg: LeftRightConfig): number {
    return results.reduce((sum, r) => sum + (r.correct ? cfg.correct : cfg.wrong), 0);
  },
} satisfies ParallelRules<LeftRightConfig, LeftRightPuzzle, unknown>;
