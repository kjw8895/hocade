// template-board 규칙 (docs/GAMES.md). 판형 (ARCHITECTURE §5.2b): 판 하나를 모두 같이 받고 각자 수를 둔다.
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
//
// 뼈대 규칙: 외우기 동안 정답 숫자를 보여 주고, 고르기에서 숫자 카드 중 정답을 골라 제출한다.
// Board·Play·move·result를 이 게임에 맞게 바꾼다. Play는 DO Storage에 그대로 저장되므로 JSON 값만 담는다.
// 남의 play에 따라 결과가 갈리면(눈치 숫자: 겹침) 선택 훅 settle로 모두를 한꺼번에 채점한다 (ARCHITECTURE §5.2b).
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { manifest, type TemplateBoardDifficulty } from "./manifest";

export interface TemplateBoardConfig {
  /** 카드 수 */
  cards: number;
  /** 정답 수 = 고를 수 있는 최대 장수 */
  answers: number;
  /** 외우기 시간 (이 전에 온 수는 받지 않는다) */
  memorizeMs: number;
}

export const CONFIGS = {
  normal: { cards: 9, answers: 2, memorizeMs: 3_000 },
  hard: { cards: 12, answers: 3, memorizeMs: 3_000 },
} as const satisfies Record<TemplateBoardDifficulty, TemplateBoardConfig>;

export interface TemplateBoardBoard {
  /** 카드에 적힌 숫자 (자리 순서) */
  cards: number[];
  /** 정답 카드의 자리 번호 */
  answers: number[];
}

export interface TemplateBoardPlay {
  /** 고른 카드 자리 번호 */
  picked: number[];
  /** 제출한 시각(라운드 시작 기준 ms). 제출 전이면 null */
  submittedAt: number | null;
}

/** 수: 지금 고른 카드 전체, submit이면 확정 */
interface Move {
  cards: number[];
  submit?: boolean;
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다. 쓸 수 없으면 null */
function parseMove(move: unknown, cfg: TemplateBoardConfig): Move | null {
  const m = move as { cards?: unknown; submit?: unknown } | null;
  if (typeof m !== "object" || m === null || !Array.isArray(m.cards)) return null;
  const cards = m.cards;
  if (cards.length > cfg.answers) return null;
  if (!cards.every((c) => Number.isInteger(c) && c >= 0 && c < cfg.cards)) return null;
  if (new Set(cards).size !== cards.length) return null;
  return { cards: cards as number[], submit: m.submit === true };
}

export const rules = {
  config(difficulty: string): TemplateBoardConfig {
    return CONFIGS[difficulty as TemplateBoardDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 판: 1~99에서 서로 다른 숫자를 뽑아 카드로, 그중 몇 장을 정답으로. 인원에 따라 판이 달라지면 세 번째 인자 playerCount(경기 시작 인원)를 받는다 */
  board(rng: Rng, cfg: TemplateBoardConfig): TemplateBoardBoard {
    const numbers = rng.shuffle(Array.from({ length: 99 }, (_, i) => i + 1)).slice(0, cfg.cards);
    const answers = rng
      .shuffle(Array.from({ length: cfg.cards }, (_, i) => i))
      .slice(0, cfg.answers)
      .sort((a, b) => a - b);
    return { cards: numbers, answers };
  },

  start(): TemplateBoardPlay {
    return { picked: [], submittedAt: null };
  },

  /** 외우기 전, 제출 뒤, 모양이 틀린 수는 받지 않는다 */
  move(
    _board: TemplateBoardBoard,
    play: TemplateBoardPlay,
    move: unknown,
    atMs: number,
    cfg: TemplateBoardConfig,
  ): TemplateBoardPlay {
    if (atMs < cfg.memorizeMs || play.submittedAt !== null) return play;
    const m = parseMove(move, cfg);
    if (!m) return play;
    return { picked: [...m.cards], submittedAt: m.submit ? atMs : null };
  },

  /** 맞힌 수. 기준 시각은 제출 시각, 제출하지 않았으면 끝 */
  result(
    board: TemplateBoardBoard,
    play: TemplateBoardPlay,
    _cfg: TemplateBoardConfig,
    endMs: number,
  ): BoardResult {
    return {
      value: play.picked.filter((c) => board.answers.includes(c)).length,
      atMs: play.submittedAt ?? endMs,
    };
  },
} satisfies BoardRules<TemplateBoardConfig, TemplateBoardBoard, TemplateBoardPlay>;
