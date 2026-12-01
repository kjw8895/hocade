// 다른 색 한 칸 규칙 (docs/GAMES.md). A형 판형 (ARCHITECTURE §5.2b): 판 14장을 모두 같은 순서로 받는다.
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
//
// 판 14장(크기·색·다른 칸 위치)은 라운드 시드로 한꺼번에 만든다. play는 푼 판 수·틀린 횟수·다 푼 시각·점수가 마지막으로
// 바뀐 시각뿐이다. 점수 = 푼 판 수 − 틀린 횟수, 같으면 그 점수에 먼저 닿은 사람이 위 (2026-12-01 사용자 결정, SPEC M5-65)
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { manifest, type OddTileDifficulty } from "./manifest";

export interface OddTileConfig {
  /** 판마다 한 변의 칸 수 (판 수 = 길이) */
  sizes: readonly number[];
  /** 1판의 밝기 차이 (HSL 밝기 %p) */
  firstDiff: number;
  /** 고르게 줄어드는 구간의 마지막 판(tailDiffs 앞 판)의 밝기 차이. 1판부터 여기까지 판마다 고르게 줄어든다 */
  lastDiff: number;
  /** 그 뒤 마지막 판들의 밝기 차이 (판 순서대로). 가장 큰 판을 더 촘촘히 어렵게 한다 */
  tailDiffs: readonly number[];
  /** 틀린 한 번의 감점 (점) */
  penalty: number;
  /** 쓰지 않는 색상 범위 [시작, 끝) (도). 같은 밝기 차이라도 덜 보인다 */
  skipHue: readonly [number, number];
  /** 기본 채도·밝기 범위 (양 끝 포함, %) */
  sat: readonly [number, number];
  light: readonly [number, number];
}

/**
 * 값은 SPEC Q95. 판 14장(2×2~8×8 크기마다 2장)·밝기 차이 1~12판 30→5 고르게 + 8×8 두 판 4·3·틀리면 -1점은
 * 2026-12-01 사용자 결정 (SPEC M5-65. 처음 정한 12장·최저 7이 실제 화면에서 너무 쉬웠다). 피하는 색상(skipHue)만 임시값
 */
export const CONFIGS = {
  normal: {
    sizes: [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8],
    firstDiff: 30,
    lastDiff: 5,
    tailDiffs: [4, 3],
    penalty: 1,
    skipHue: [220, 280],
    sat: [55, 75],
    light: [42, 56],
  },
} as const satisfies Record<OddTileDifficulty, OddTileConfig>;

export interface OddTileLevel {
  /** 한 변의 칸 수 */
  size: number;
  /** 기본 색 (HSL) */
  hue: number;
  sat: number;
  light: number;
  /** 다른 칸 자리 (0 ~ size² - 1, 행 우선) */
  odd: number;
  /** 다른 칸의 밝기 = light + delta (밝거나 어둡다) */
  delta: number;
}

export interface OddTileBoard {
  levels: OddTileLevel[];
}

export interface OddTilePlay {
  /** 푼 판 수 = 지금 판 번호 (0부터) */
  solved: number;
  /** 틀린 횟수 */
  wrong: number;
  /** 마지막 판을 맞힌 시각(라운드 시작 기준 ms). 다 풀기 전이면 null */
  doneAtMs: number | null;
  /** 점수가 마지막으로 바뀐(맞히거나 틀린) 시각. 같은 점수끼리는 이것이 이른 쪽이 위다. 아직 안 눌렀으면 null */
  atMs: number | null;
}

/** k번째 판(0부터)의 밝기 차이: 마지막 tailDiffs 판은 그 값, 그 앞은 firstDiff에서 lastDiff까지 고르게 */
export function diffOf(cfg: OddTileConfig, k: number): number {
  const ramp = cfg.sizes.length - cfg.tailDiffs.length;
  if (k >= ramp) return cfg.tailDiffs[k - ramp] ?? cfg.lastDiff;
  const last = ramp - 1;
  if (last <= 0) return cfg.lastDiff;
  return cfg.firstDiff - ((cfg.firstDiff - cfg.lastDiff) * k) / last;
}

/** 0 ~ 360 - 제외 폭에서 뽑은 값을 제외 범위 뒤로 민다 */
function pickHue(rng: Rng, cfg: OddTileConfig): number {
  const [from, to] = cfg.skipHue;
  const h = rng.int(0, 359 - (to - from));
  return h >= from ? h + (to - from) : h;
}

export const rules = {
  config(difficulty: string): OddTileConfig {
    return CONFIGS[difficulty as OddTileDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /** 판 14장: 색·다른 칸 위치·밝은지 어두운지를 시드로. 모두에게 같다 */
  board(rng: Rng, cfg: OddTileConfig): OddTileBoard {
    return {
      levels: cfg.sizes.map((size, k) => {
        const hue = pickHue(rng, cfg);
        const sat = rng.int(cfg.sat[0], cfg.sat[1]);
        const light = rng.int(cfg.light[0], cfg.light[1]);
        const odd = rng.int(0, size * size - 1);
        const sign = rng.int(0, 1) === 0 ? -1 : 1;
        return { size, hue, sat, light, odd, delta: sign * diffOf(cfg, k) };
      }),
    };
  },

  start(): OddTilePlay {
    return { solved: 0, wrong: 0, doneAtMs: null, atMs: null };
  },

  /**
   * 누른 칸 하나. 지금 판의 다른 칸이면 다음 판으로(마지막 판이면 그 시각을 기록), 다른 칸이 아니면 틀린 횟수 +1이고
   * 판은 그대로. 다 푼 뒤의 수, 지금 판 범위(0 ~ size² - 1) 밖이거나 정수가 아닌 칸은 무시한다
   */
  move(board: OddTileBoard, play: OddTilePlay, move: unknown, atMs: number): OddTilePlay {
    const level = board.levels[play.solved];
    if (play.doneAtMs !== null || !level) return play;
    if (typeof move !== "number" || !Number.isInteger(move)) return play;
    if (move < 0 || move >= level.size * level.size) return play;
    if (move !== level.odd) return { ...play, wrong: play.wrong + 1, atMs };
    const solved = play.solved + 1;
    return { ...play, solved, doneAtMs: solved === board.levels.length ? atMs : null, atMs };
  },

  /**
   * 점수 = 푼 판 수 − 틀린 횟수 × 감점 (높을수록 앞, 0 아래로도 내려간다: 글자 말고 색깔과 같다).
   * 같은 점수면 그 점수에 먼저 닿은 사람이 위(manifest tieBreak earliest, atMs). 그 시각을 기록으로 함께 보여 준다
   * ("12점 · 21.34초"). 아무것도 누르지 않았으면 기준 시각은 끝이고 기록은 없다
   */
  result(_board: OddTileBoard, play: OddTilePlay, cfg: OddTileConfig, endMs: number): BoardResult {
    const value = play.solved - play.wrong * cfg.penalty;
    if (play.atMs === null) return { value, atMs: endMs };
    return { value, atMs: play.atMs, record: play.atMs };
  },
} satisfies BoardRules<OddTileConfig, OddTileBoard, OddTilePlay>;
