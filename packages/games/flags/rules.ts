// 만국기 규칙 (docs/GAMES.md). A형 판형 (ARCHITECTURE §5.2b): 판 하나를 모두 같이 받고 각자 카드를 고른다.
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { COUNTRIES, GROUPS } from "./data";
import { manifest, type FlagsDifficulty } from "./manifest";

export interface FlagsConfig {
  /** 카드 수 (열은 늘 5) */
  cards: number;
  /** 정답 국기 수 = 고를 수 있는 최대 장수 */
  answers: number;
  /** 정답마다 같은 묶음에서 넣는 미끼 수 (임시값) */
  decoys: number;
  /**
   * 외우기에서 정답 국기 한 장을 보여 주는 시간 (임시값, SPEC Q56).
   * 씬 로딩이 늦으면 씬이 남은 외우기 시간을 모든 장에 똑같이 나눠 조금 짧아진다
   */
  showMs: number;
  /** 외우기에서 정답 5장을 1→5 순서로 보여 주는 것을 되풀이하는 횟수 (임시값) */
  laps: number;
  /** 외우기 시간 = showMs × answers × laps. 이 전에 온 선택·제출은 받지 않는다 */
  memorizeMs: number;
}

/** 한 장 1.2초 × 5장 × 3번 = 외우기 18초 (manifest.durationSec = 외우기 18 + 고르기 20) */
const MEMORIZE = { answers: 5, showMs: 1_200, laps: 3, memorizeMs: 1_200 * 5 * 3 };

export const CONFIGS = {
  normal: { cards: 25, decoys: 1, ...MEMORIZE },
  hard: { cards: 30, decoys: 1, ...MEMORIZE },
} as const satisfies Record<FlagsDifficulty, FlagsConfig>;

export interface FlagsBoard {
  /** 정답 국기 코드 (외우기에서 이 순서로 보여 준다) */
  answers: string[];
  /** 카드 자리별 국기 코드 (행 우선) */
  cards: string[];
}

export interface FlagsPlay {
  /** 고른 카드 자리 번호 */
  picked: number[];
  /** 제출한 시각(라운드 시작 기준 ms). 제출 전이면 null */
  submittedAt: number | null;
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다. 쓸 수 없으면 null */
function parseMove(move: unknown, cfg: FlagsConfig): { cards: number[]; submit: boolean } | null {
  const m = move as { cards?: unknown; submit?: unknown } | null;
  if (typeof m !== "object" || m === null || !Array.isArray(m.cards)) return null;
  const cards: unknown[] = m.cards;
  if (cards.length > cfg.answers) return null;
  if (!cards.every((c) => Number.isInteger(c) && (c as number) >= 0 && (c as number) < cfg.cards)) {
    return null;
  }
  if (new Set(cards).size !== cards.length) return null;
  return { cards: cards as number[], submit: m.submit === true };
}

export const rules = {
  config(difficulty: string): FlagsConfig {
    return CONFIGS[difficulty as FlagsDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 판: 정답은 서로 다른 묶음에서 하나씩, 정답마다 같은 묶음의 다른 국기를 미끼로,
   * 나머지는 남은 국기에서 무작위로 채운다. 같은 국기는 한 장. 카드 위치도 시드로 섞는다.
   * 닮은 국기(인도네시아·모나코 등)는 같은 묶음이라 정답과 미끼로 함께 나온다 (docs/GAMES.md)
   */
  board(rng: Rng, cfg: FlagsConfig): FlagsBoard {
    const groups = rng.shuffle(GROUPS).slice(0, cfg.answers);
    const answers = groups.map((g) => rng.pick(g));
    const decoys = groups.flatMap((g, i) =>
      rng.shuffle(g.filter((c) => c !== answers[i])).slice(0, cfg.decoys),
    );
    const used = new Set([...answers, ...decoys]);
    const rest = rng
      .shuffle(Object.keys(COUNTRIES).filter((c) => !used.has(c)))
      .slice(0, cfg.cards - used.size);
    return { answers, cards: rng.shuffle([...answers, ...decoys, ...rest]) };
  },

  start(): FlagsPlay {
    return { picked: [], submittedAt: null };
  },

  /**
   * 선택이 바뀔 때마다 고른 카드 전체가 온다 (순서가 꼬여도 마지막 것이 맞다). submit이면 확정.
   * 외우기가 끝나기 전, 제출 뒤, 모양이 틀린 수(5장 초과·중복·범위 밖)는 받지 않는다
   */
  move(
    _board: FlagsBoard,
    play: FlagsPlay,
    move: unknown,
    atMs: number,
    cfg: FlagsConfig,
  ): FlagsPlay {
    if (atMs < cfg.memorizeMs || play.submittedAt !== null) return play;
    const m = parseMove(move, cfg);
    if (!m) return play;
    return { picked: [...m.cards], submittedAt: m.submit ? atMs : null };
  },

  /**
   * 점수 = 고른 카드 중 정답 수 (틀린 카드는 감점 없음). 기준 시각은 제출 시각,
   * 제출하지 않고 시간이 끝났으면 고르기가 끝난 시각(제한시간)
   */
  result(board: FlagsBoard, play: FlagsPlay, _cfg: FlagsConfig, endMs: number): BoardResult {
    return {
      value: play.picked.filter((i) => board.answers.includes(board.cards[i]!)).length,
      atMs: play.submittedAt ?? endMs,
    };
  },
} satisfies BoardRules<FlagsConfig, FlagsBoard, FlagsPlay>;
