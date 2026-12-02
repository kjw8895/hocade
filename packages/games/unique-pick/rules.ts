// 눈치 숫자 규칙 (docs/GAMES.md "눈치 숫자", SPEC M5-63·Q97). A형 판형 (ARCHITECTURE §5.2b).
// 1~N(N = 참가자 수, 혼자면 3) 중 하나를 고른다. 고르기 시간 안에는 바꿀 수 있다.
// 혼자만 고른 숫자가 큰 순이고, 겹치거나 고르지 않은 사람은 탈락(공동 꼴찌·0점)이다.
// 남의 선택에 따라 결과가 갈리므로 settle로 모두를 한꺼번에 채점한다 (SPEC M5-61).
// 결정적 순수 함수: 난수·시각을 쓰지 않는다. Phaser·DOM import 금지.
import type { BoardResult, BoardRules, PlayerId } from "@hocade/shared";
import { manifest, type UniquePickDifficulty } from "./manifest";

/** 난이도가 없어 설정할 값이 없다 */
export type UniquePickConfig = Record<string, never>;

export const CONFIGS = {
  normal: {},
} as const satisfies Record<UniquePickDifficulty, UniquePickConfig>;

/** 판이 없다 (숫자 범위는 참가자 수로 정해져 settle이 안다) */
export type UniquePickBoard = Record<string, never>;

export interface UniquePickPlay {
  /** 고른 숫자. 아직 고르지 않았으면 null */
  pick: number | null;
}

/** 혼자 연습의 숫자 범위 (실제 최소 인원 게임과 같은 화면, 2026-12-01 사용자 결정) */
export const SOLO_RANGE = 3;

/**
 * 참가자 수 → 고를 수 있는 가장 큰 숫자. 혼자·2명이면 3. 로비에서 2명은 고를 수 없지만,
 * 3명으로 시작한 경기에서 한 명이 빠지면 2명으로 한다 (SPEC Q19)
 */
export function pickRange(participants: number): number {
  return Math.max(participants, SOLO_RANGE);
}

/** 수는 숫자 하나. 판이 범위를 몰라 1~방 최대 인원(players.max)만 거르고, 범위 밖은 settle이 무시한다 */
function parseMove(move: unknown): number | null {
  return typeof move === "number" &&
    Number.isInteger(move) &&
    move >= 1 &&
    move <= manifest.players.max
    ? move
    : null;
}

/** 범위 안 숫자면 그 숫자, 아니면(고르지 않음·범위 밖) null */
function pickIn(play: UniquePickPlay | undefined, range: number): number | null {
  const pick = play?.pick;
  return typeof pick === "number" && Number.isInteger(pick) && pick >= 1 && pick <= range
    ? pick
    : null;
}

export const rules = {
  config(difficulty: string): UniquePickConfig {
    return CONFIGS[difficulty as UniquePickDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  board(): UniquePickBoard {
    return {};
  },

  start(): UniquePickPlay {
    return { pick: null };
  },

  /** 고른 숫자를 바꾼다 (시간 안에는 몇 번이든). 모양이 틀린 수는 받지 않는다 */
  move(_board: UniquePickBoard, play: UniquePickPlay, move: unknown): UniquePickPlay {
    const pick = parseMove(move);
    return pick === null || pick === play.pick ? play : { pick };
  },

  /** 한 사람만 볼 때(혼자): 겹칠 사람이 없어 고른 숫자 그대로. 고르지 않았으면 탈락이지만 혼자라 1등이다 */
  result(board: UniquePickBoard, play: UniquePickPlay): BoardResult {
    return rules.settle(board, { solo: play })["solo"]!;
  },

  /**
   * 모두를 한꺼번에: 혼자 고른 숫자는 value = 숫자, 겹친 숫자는 value·record = 숫자 + 탈락,
   * 고르지 않음(범위 밖 포함)은 value 0 + 탈락. 탈락은 공동 꼴찌·0점 (rankByValue)
   */
  settle(
    _board: UniquePickBoard,
    plays: Readonly<Record<PlayerId, UniquePickPlay>>,
  ): Record<PlayerId, BoardResult> {
    const ids = Object.keys(plays);
    const range = pickRange(ids.length);
    const picks = new Map(ids.map((id) => [id, pickIn(plays[id], range)]));
    const counts = new Map<number, number>();
    for (const pick of picks.values()) {
      if (pick !== null) counts.set(pick, (counts.get(pick) ?? 0) + 1);
    }
    const out: Record<PlayerId, BoardResult> = {};
    for (const [id, pick] of picks) {
      if (pick === null) out[id] = { value: 0, eliminated: true };
      else if (counts.get(pick)! > 1) out[id] = { value: pick, record: pick, eliminated: true };
      else out[id] = { value: pick };
    }
    return out;
  },
} satisfies BoardRules<UniquePickConfig, UniquePickBoard, UniquePickPlay>;
