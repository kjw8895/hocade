// 그린라이트 규칙 (docs/GAMES.md "그린라이트", SPEC Q136). 결정적 순수 함수: 난수는 넘겨받은 rng, 시간은 넘겨받은 값만 쓴다.
//
// 판 = 다섯 문제의 신호열(초록까지의 대기와 가짜 신호). 모두에게 같다.
// 각자 앞 문제가 끝나면 1초 쉬고 다음 문제가 시작되므로, 초록이 켜지는 시각은 사람마다 그 사람의 기록으로 다시 계산한다.
// 수는 { q, at }: at은 브라우저가 잰 "플레이 시작부터 누른 순간까지"(ms), 1초 동안 안 누르면 null.
// 통신 지연이 섞이지 않게 브라우저 값을 쓰고, 받은 시각(atMs)과 2초 넘게 다르면 받은 시각을 쓴다 (10초세기와 같은 예외, ADR-18).
// 브라우저도 같은 move로 자기 기록을 계산하므로 다음 신호 시각이 서버와 같다
import type { BoardRules, Rng } from "@hocade/shared";
import { manifest } from "./manifest";

/** 문제 수 */
export const PUZZLES = 5;
/** 첫 문제는 플레이 시작 1초 뒤, 문제 사이 1초 쉬기 (기록을 보여 주는 시간) */
export const LEAD_MS = 1_000;
export const REST_MS = 1_000;
/** 초록 뒤 이 안에 안 누르면 늦음 */
export const WINDOW_MS = 1_000;
/** 실격·늦음·못 한 문제의 기록 */
export const PENALTY_MS = 1_000;
/** 이보다 빠르면 사람이 본 반응이 아니라 미리 누른 것으로 보고 실격 */
export const MIN_REACTION_MS = 100;
/** 초록까지의 전체 대기 */
export const WAIT_MIN_MS = 2_000;
export const WAIT_MAX_MS = 6_000;
/** 문제 시작 직후·초록 직전에는 가짜를 두지 않는다, 가짜끼리 띄우는 간격 */
export const EDGE_MS = 600;
export const GAP_MS = 600;
/** 브라우저 기록과 받은 시각의 차이가 이보다 크면 받은 시각을 쓴다 */
export const TOLERANCE_MS = 2_000;

/** 가짜 신호 종류: 노랑, 빨강 깜빡, 위·가운데 함께, 배경 번쩍(신호등은 모두 꺼짐). 모두 아래 칸(초록)은 쓰지 않는다 */
export const FAKE_KINDS = ["yellow", "blink", "both", "flash"] as const;
export type FakeKind = (typeof FAKE_KINDS)[number];
export const FAKE_MS: Record<FakeKind, number> = { yellow: 500, blink: 450, both: 500, flash: 200 };
/** 빨강 깜빡: 0.15초씩 꺼짐 → 켜짐 → 꺼짐 */
export const BLINK_STEP_MS = 150;
/** 문제마다 가짜 횟수 0·1·2·3번의 비율(%) */
export const FAKE_COUNT_WEIGHTS = [20, 40, 30, 10] as const;

export interface Fake {
  /** 문제 시작 기준 켜지는 시각(ms) */
  at: number;
  kind: FakeKind;
}

export interface Signal {
  /** 문제 시작 기준 초록이 켜지는 시각(ms) */
  wait: number;
  /** 시각 순서 */
  fakes: Fake[];
}

export interface GreenLightBoard {
  signals: Signal[];
}

export type Outcome = "ok" | "early" | "fast" | "late";

export interface Mark {
  /** 기록(ms). 실격·늦음은 PENALTY_MS */
  ms: number;
  outcome: Outcome;
  /** 이 문제가 끝난 시각 (플레이 시작 기준 ms). 다음 문제는 이 1초 뒤 시작한다 */
  end: number;
}

export interface GreenLightPlay {
  marks: Mark[];
}

/** 받는 수 */
export interface GreenLightMove {
  q: number;
  at: number | null;
}

/** 수를 받을 수 있는 가장 늦은 시각 (제한시간 + 늦게 온 수 허용) */
const LAST_MS = manifest.durationSec * 1000 + (manifest.lateMs ?? 0);

/** 문제 하나의 신호열. 가짜 횟수와 종류를 먼저 정하고, 들어갈 만큼 대기를 고른 뒤 남는 시간을 가짜 사이에 나눈다 */
export function makeSignal(rng: Pick<Rng, "int">): Signal {
  const roll = rng.int(1, 100);
  let count = 0;
  for (let acc = 0; count < FAKE_COUNT_WEIGHTS.length; count++) {
    acc += FAKE_COUNT_WEIGHTS[count]!;
    if (roll <= acc) break;
  }
  const kinds: FakeKind[] = [];
  for (let i = 0; i < count; i++) {
    // 배경 번쩍은 연달아 두지 않는다 (번쩍임이 1초에 한 번을 넘지 않게)
    const choices = kinds.at(-1) === "flash" ? FAKE_KINDS.filter((k) => k !== "flash") : FAKE_KINDS;
    kinds.push(choices[rng.int(0, choices.length - 1)]!);
  }
  const busy = kinds.reduce((sum, k) => sum + FAKE_MS[k], 0);
  const need = count === 0 ? 0 : EDGE_MS * 2 + busy + GAP_MS * (count - 1);
  const wait = rng.int(Math.max(WAIT_MIN_MS, need), WAIT_MAX_MS);
  // 남는 시간을 가짜 앞뒤 count+1 칸에 나눈다 (자른 곳 count개를 골라 정렬)
  const slack = wait - need;
  const cuts = kinds.map(() => rng.int(0, slack)).sort((a, b) => a - b);
  const fakes: Fake[] = [];
  let at = EDGE_MS;
  kinds.forEach((kind, i) => {
    fakes.push({ at: at + cuts[i]!, kind });
    at += FAKE_MS[kind] + GAP_MS;
  });
  return { wait, fakes };
}

/** 신호등 상태: 위(빨강)·가운데(노랑)·아래(초록) 칸과 배경 번쩍 */
export interface Lamps {
  red: boolean;
  yellow: boolean;
  green: boolean;
  flash: boolean;
}

/** 문제 시작 기준 t(ms)의 신호등. 초록이 켜진 뒤에는 초록만 켜진다 */
export function lampsAt(signal: Signal, t: number): Lamps {
  if (t >= signal.wait) return { red: false, yellow: false, green: true, flash: false };
  const lamps = { red: true, yellow: false, green: false, flash: false };
  for (const fake of signal.fakes) {
    const dt = t - fake.at;
    if (dt < 0 || dt >= FAKE_MS[fake.kind]) continue;
    if (fake.kind === "yellow") {
      lamps.red = false;
      lamps.yellow = true;
    } else if (fake.kind === "blink") {
      lamps.red = Math.floor(dt / BLINK_STEP_MS) % 2 === 1;
    } else if (fake.kind === "both") {
      lamps.yellow = true;
    } else {
      // 배경만 밝아지고 신호등은 모두 꺼진다 (초록이 켜지는 순간과 헷갈리게)
      lamps.red = false;
      lamps.flash = true;
    }
  }
  return lamps;
}

/** q번 문제가 시작되는 시각 (플레이 시작 기준 ms). 앞 문제가 끝난 1초 뒤, 첫 문제는 1초 */
export function puzzleStart(play: GreenLightPlay, q: number): number {
  return q === 0 ? LEAD_MS : play.marks[q - 1]!.end + REST_MS;
}

/** q번 문제의 초록이 켜지는 시각 (플레이 시작 기준 ms) */
export function greenAt(board: GreenLightBoard, play: GreenLightPlay, q: number): number {
  return puzzleStart(play, q) + board.signals[q]!.wait;
}

/** 받은 수의 모양 검사. 아니면 null */
export function parseMove(move: unknown): GreenLightMove | null {
  if (typeof move !== "object" || move === null) return null;
  const { q, at } = move as { q?: unknown; at?: unknown };
  if (typeof q !== "number" || !Number.isInteger(q) || q < 0 || q >= PUZZLES) return null;
  if (at === null) return { q, at: null };
  if (typeof at !== "number" || !Number.isFinite(at) || at < 0 || at > LAST_MS) return null;
  return { q, at };
}

/** 다섯 문제 평균(ms, 반올림). 못 한 문제는 PENALTY_MS */
export function average(play: GreenLightPlay): number {
  const sum = play.marks.reduce((s, m) => s + m.ms, 0) + (PUZZLES - play.marks.length) * PENALTY_MS;
  return Math.round(sum / PUZZLES);
}

export const rules = {
  config(): Record<string, never> {
    return {};
  },

  board(rng: Rng): GreenLightBoard {
    return { signals: Array.from({ length: PUZZLES }, () => makeSignal(rng)) };
  },

  start(): GreenLightPlay {
    return { marks: [] };
  },

  /**
   * 문제는 순서대로 한 번씩. 누른 시각은 브라우저 값(at), 받은 시각과 2초 넘게 다르면 받은 시각.
   * 초록 전이면 실격, 0.1초 미만이면 실격, 1초 넘으면 늦음 (셋 다 1000ms). 문제가 시작되기 전으로 계산되는 수는 받지 않는다
   */
  move(board: GreenLightBoard, play: GreenLightPlay, move: unknown, atMs: number) {
    const m = parseMove(move);
    if (!m || m.q !== play.marks.length) return play;
    const start = puzzleStart(play, m.q);
    const green = start + board.signals[m.q]!.wait;
    let mark: Mark;
    if (m.at === null) {
      mark = { ms: PENALTY_MS, outcome: "late", end: green + WINDOW_MS };
    } else {
      const press = Math.round(Math.abs(m.at - atMs) <= TOLERANCE_MS ? m.at : atMs);
      if (press < start) return play;
      const reaction = press - green;
      if (reaction < 0) mark = { ms: PENALTY_MS, outcome: "early", end: press };
      else if (reaction < MIN_REACTION_MS) mark = { ms: PENALTY_MS, outcome: "fast", end: press };
      else if (reaction > WINDOW_MS) {
        mark = { ms: PENALTY_MS, outcome: "late", end: green + WINDOW_MS };
      } else mark = { ms: reaction, outcome: "ok", end: press };
    }
    return { marks: [...play.marks, mark] };
  },

  /** 다섯 문제를 다 끝냈으면 참 (모두 끝나면 2초 뒤 끝, allDoneEndSec) */
  done(_board: GreenLightBoard, play: GreenLightPlay) {
    return play.marks.length >= PUZZLES;
  },

  /** 평균(ms)이 빠른 순. 탈락은 없다 */
  result(_board: GreenLightBoard, play: GreenLightPlay) {
    return { value: average(play) };
  },
} satisfies BoardRules<Record<string, never>, GreenLightBoard, GreenLightPlay>;
