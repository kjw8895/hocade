// 순서대로 콕 규칙 (docs/GAMES.md). A형 판형 (ARCHITECTURE §5.2b): 판 하나를 각자 순서대로 바꿔 간다.
// 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다. Phaser·DOM import 금지.
//
// 타일 숫자는 저장하지 않고 계산한다. 다음 숫자 n을 맞히면 n이 있던 자리가 n + 20이 되므로
// 원래 수 s인 자리의 지금 숫자 = s + 20 × (그 자리를 맞힌 횟수). 판에는 늘 연속된 숫자 20개가 있다.
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { manifest } from "./manifest";

export interface NumberOrderConfig {
  /** 타일 수 (1~tiles가 한 번씩) */
  tiles: number;
  /** 열 수 (4열 × 5행) */
  cols: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { tiles: 20, cols: 4, correct: 1, wrong: -1 },
} as const satisfies Record<(typeof manifest.difficulties)[number], NumberOrderConfig>;

export interface NumberOrderBoard {
  /** 자리(0~19, 행 우선)별 처음 숫자. 1~20이 한 번씩 */
  start: number[];
}

export interface NumberOrderPlay {
  /** 다음에 누를 숫자 */
  next: number;
  correct: number;
  wrong: number;
}

/** 숫자 n이 있는(있게 될) 자리 */
export function slotOf(board: NumberOrderBoard, n: number): number {
  const tiles = board.start.length;
  return board.start.indexOf(((n - 1) % tiles) + 1);
}

/** 자리 i의 지금 숫자 */
export function tileNumber(board: NumberOrderBoard, play: NumberOrderPlay, i: number): number {
  const tiles = board.start.length;
  const s = board.start[i]!;
  const done = play.next - 1; // 지금까지 맞힌 숫자: 1 ~ done
  const hits = done < s ? 0 : Math.floor((done - s) / tiles) + 1;
  return s + tiles * hits;
}

export const rules = {
  config(difficulty: string): NumberOrderConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 첫 배치: 1~tiles를 시드로 섞는다. 모두에게 같다 */
  board(rng: Rng, cfg: NumberOrderConfig): NumberOrderBoard {
    return { start: rng.shuffle(Array.from({ length: cfg.tiles }, (_, i) => i + 1)) };
  },

  start(): NumberOrderPlay {
    return { next: 1, correct: 0, wrong: 0 };
  },

  /**
   * 누른 자리 하나. 다음 숫자 자리면 +1이고 다음 숫자가 1 커진다. 다른 자리면 -1이고 판·다음 숫자는 그대로.
   * 자리가 0~tiles-1 정수가 아니면 무시한다 (클라이언트 값을 믿지 않는다)
   */
  move(
    board: NumberOrderBoard,
    play: NumberOrderPlay,
    move: unknown,
    _atMs: number,
    cfg: NumberOrderConfig,
  ): NumberOrderPlay {
    if (typeof move !== "number" || !Number.isInteger(move) || move < 0 || move >= cfg.tiles) {
      return play;
    }
    return move === slotOf(board, play.next)
      ? { ...play, next: play.next + 1, correct: play.correct + 1 }
      : { ...play, wrong: play.wrong + 1 };
  },

  /** 점수 = 맞힌 수 × 정답 점수 + 틀린 수 × 오답 점수 (같은 점수는 공동 순위라 기준 시각 없음) */
  result(_board: NumberOrderBoard, play: NumberOrderPlay, cfg: NumberOrderConfig): BoardResult {
    return { value: play.correct * cfg.correct + play.wrong * cfg.wrong };
  },
} satisfies BoardRules<NumberOrderConfig, NumberOrderBoard, NumberOrderPlay>;
