// 순서대로 콕 규칙 (docs/GAMES.md). A형 판형 (ARCHITECTURE §5.2b): 판 하나를 각자 순서대로 바꿔 간다.
// 결정적 순수 함수: 난수는 넘겨받은 Rng만 쓴다. Phaser·DOM import 금지.
//
// 숫자는 20개씩 한 묶음(1~20, 21~40, …)이고, 묶음마다 배치를 시드로 따로 섞는다. 한 묶음의 숫자를 맞히면 그 자리에
// 다음 묶음의 숫자가 나온다. 한 묶음을 다 맞히면 다음 묶음이 모두 나와 있으므로 다음에 누를 숫자는 늘 판에 있다.
// 타일 숫자는 저장하지 않고 배치와 "지금까지 맞힌 수"로 계산한다.
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { manifest } from "./manifest";

export interface NumberOrderConfig {
  /** 타일 수 (1~tiles가 한 번씩) */
  tiles: number;
  /** 미리 섞어 두는 묶음 수. 20초 안에 다 쓸 수 없을 만큼 넉넉하면 된다 */
  sets: number;
  /** 열 수 (4열 × 5행) */
  cols: number;
  /** 정답 한 건 점수 */
  correct: number;
  /** 오답 한 건 점수. 음수라 총점도 음수가 될 수 있다 (점수형 공통 규칙) */
  wrong: number;
}

export const CONFIGS = {
  normal: { tiles: 20, sets: 10, cols: 4, correct: 1, wrong: -1 },
} as const satisfies Record<(typeof manifest.difficulties)[number], NumberOrderConfig>;

export interface NumberOrderBoard {
  /**
   * 묶음별 배치: layouts[묶음][자리(0~19, 행 우선)] = 묶음 안 순번 1~20 (한 번씩). 첫 묶음은 처음 숫자 그대로다.
   * 미리 만든 묶음을 다 쓰면 처음 배치부터 다시 쓴다
   */
  layouts: number[][];
}

export interface NumberOrderPlay {
  /** 다음에 누를 숫자 */
  next: number;
  correct: number;
  wrong: number;
}

/** 묶음 b의 배치 */
function layoutOf(board: NumberOrderBoard, b: number): number[] {
  return board.layouts[b % board.layouts.length]!;
}

/** 숫자 n이 있는(있게 될) 자리 */
export function slotOf(board: NumberOrderBoard, n: number): number {
  const tiles = board.layouts[0]!.length;
  return layoutOf(board, Math.floor((n - 1) / tiles)).indexOf(((n - 1) % tiles) + 1);
}

/** 자리 i의 지금 숫자: 지금 묶음에서 아직 안 맞힌 자리면 그 숫자, 맞힌 자리면 다음 묶음의 숫자 */
export function tileNumber(board: NumberOrderBoard, play: NumberOrderPlay, i: number): number {
  const tiles = board.layouts[0]!.length;
  const done = play.next - 1; // 지금까지 맞힌 숫자: 1 ~ done
  const b = Math.floor(done / tiles);
  const now = layoutOf(board, b)[i]!;
  return now > done % tiles ? b * tiles + now : (b + 1) * tiles + layoutOf(board, b + 1)[i]!;
}

export const rules = {
  config(difficulty: string): NumberOrderConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 묶음마다 1~tiles를 시드로 섞는다. 모두에게 같으므로 같은 숫자가 같은 자리에 나온다 */
  board(rng: Rng, cfg: NumberOrderConfig): NumberOrderBoard {
    const order = Array.from({ length: cfg.tiles }, (_, i) => i + 1);
    return { layouts: Array.from({ length: cfg.sets }, () => rng.shuffle(order)) };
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
