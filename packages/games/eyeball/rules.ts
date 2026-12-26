// 눈대중 규칙 (docs/GAMES.md "눈대중", SPEC Q149). 결정적 순수 함수: 난수는 넘겨받은 rng, 시간은 넘겨받은 atMs만 쓴다.
//
// 판 = 네 단계 문제(점 개수, 도착 지점, 각도, 비율). 모두에게 같다.
// 단계는 정해진 시간표(SCHEDULE)대로 모두 같은 시각에 넘어간다. 먼저 낸 사람의 화면에서 정답이 새지 않게,
// 정답은 모두 냈거나 시간이 끝났을 때 보여 준다. 누가 냈는지는 공유 판(submitted)으로 안다 (값은 싣지 않는다).
// 수는 { stage, value }: value는 단계마다 단위가 다른 정수 (VALUE_RANGE). 단계마다 한 번만 받는다.
// 포물선은 도착 지점을 먼저 정하고 곱셈으로만 계산한다 (엔진마다 끝자리가 다를 수 있는 삼각함수를 쓰지 않는다, ADR-20)
import type { BoardRules, PlayerSlot, Rng } from "@hocade/shared";

export const STAGES = ["dots", "landing", "angle", "ratio"] as const;
export type Stage = (typeof STAGES)[number];

export interface StageTime {
  /** 문제가 보이기 시작 */
  start: number;
  /** 답을 고를 수 있음 */
  open: number;
  /** 답 마감. 이때까지 고른 값이 자동 제출된다 */
  close: number;
}

/** 플레이 시작 기준 ms. 마감 뒤 2초는 정답 공개이고, 이어서 다음 단계가 시작된다 */
export const SCHEDULE: readonly StageTime[] = [
  { start: 1_000, open: 4_000, close: 11_000 },
  { start: 13_000, open: 14_000, close: 21_000 },
  { start: 23_000, open: 23_000, close: 31_000 },
  { start: 33_000, open: 33_000, close: 40_000 },
];
/** 마감에 자동 제출한 답이 통신 지연으로 늦게 닿아도 받는다. 정답 공개 2초보다 짧다 */
export const GRACE_MS = 1_000;
/** 브라우저 시계가 서버보다 조금 빠를 때를 위해 답 받기를 이만큼 먼저 연다 */
export const EARLY_MS = 300;

/** 점 판·바닥 선·비율 선의 좌표 0~1000 */
export const SIZE = 1_000;
export const DOTS = { min: 40, max: 80, margin: 40, gap: 65 };
/** 공이 출발하기 전 멈춰 있는 시간. 사라지는 시각은 landing 단계의 open이다 */
export const BALL_HOLD_MS = 400;

/** 단계별로 받는 정수: 개수, 바닥 위치, 0.1°, 0.1% */
export const VALUE_RANGE: readonly (readonly [number, number])[] = [
  [1, 999],
  [0, SIZE],
  [0, 3_599],
  [0, 1_000],
];

export interface Landing {
  from: number;
  /** 도착 지점 (정답) */
  to: number;
  height: number;
  /** 공이 사라지는 곳: 전체 길의 % */
  cut: number;
}

export interface EyeballBoard {
  dots: [number, number][];
  landing: Landing;
  /** 왼쪽(9시 방향)에서 dir 쪽으로 잰 각도(°) */
  angle: { target: number; dir: "cw" | "ccw" };
  /** 왼쪽 끝에서 target%. 선은 길이 len이고 판 가운데에 놓인다 */
  ratio: { target: number; len: number };
}

export interface EyeballPlay {
  /** 단계별로 낸 값. 안 냈으면 null */
  answers: (number | null)[];
}

/** 단계별로 답을 낸 사람의 자리 번호. 답 값은 싣지 않는다 */
export interface EyeballShared {
  submitted: number[][];
}

export interface EyeballMove {
  stage: number;
  value: number;
}

/** 조건에 맞는 정수를 고르게 하나 */
function pickWhere(rng: Rng, min: number, max: number, ok: (n: number) => boolean): number {
  const list: number[] = [];
  for (let n = min; n <= max; n++) if (ok(n)) list.push(n);
  return rng.pick(list);
}

/** 겹치지 않는 점 DOTS.min~max개 */
function makeDots(rng: Rng): [number, number][] {
  const count = rng.int(DOTS.min, DOTS.max);
  const dots: [number, number][] = [];
  const far = (x: number, y: number) =>
    dots.every(([a, b]) => (a - x) ** 2 + (b - y) ** 2 >= DOTS.gap ** 2);
  while (dots.length < count) {
    const x = rng.int(DOTS.margin, SIZE - DOTS.margin);
    const y = rng.int(DOTS.margin, SIZE - DOTS.margin);
    // 점이 차지하는 넓이는 많아야 판의 3분의 1이라 빈자리가 늘 있다
    if (far(x, y)) dots.push([x, y]);
  }
  return dots;
}

/** 길의 s(0~1)에서 공의 위치. y는 바닥에서 위로 */
export function ballAt(l: Landing, s: number): { x: number; y: number } {
  return { x: l.from + (l.to - l.from) * s, y: 4 * l.height * s * (1 - s) };
}

/** 받은 수의 모양 검사. 아니면 null */
export function parseMove(move: unknown): EyeballMove | null {
  if (typeof move !== "object" || move === null) return null;
  const { stage, value } = move as { stage?: unknown; value?: unknown };
  if (typeof stage !== "number" || !Number.isInteger(stage)) return null;
  const range = VALUE_RANGE[stage];
  if (!range || typeof value !== "number" || !Number.isInteger(value)) return null;
  if (value < range[0] || value > range[1]) return null;
  return { stage, value };
}

/** 모양이 맞고 그 단계의 시간 안에 온 수인지 */
function accept(move: unknown, atMs: number): EyeballMove | null {
  const m = parseMove(move);
  if (!m) return null;
  const time = SCHEDULE[m.stage]!;
  return atMs >= time.open - EARLY_MS && atMs <= time.close + GRACE_MS ? m : null;
}

/** 단계의 정답 (value와 같은 단위) */
export function answerOf(board: EyeballBoard, stage: number): number {
  if (stage === 0) return board.dots.length;
  if (stage === 1) return board.landing.to;
  if (stage === 2) return board.angle.target * 10;
  return board.ratio.target * 10;
}

/** 단계 점수 0~1000 (0.1% 단위). 안 냈으면 0 */
export function stageScore(board: EyeballBoard, stage: number, value: number | null): number {
  if (value === null) return 0;
  const answer = answerOf(board, stage);
  let error = Math.abs(value - answer);
  // 각도는 한 바퀴를 돌아 가까운 쪽으로 잰다 (359°와 1°는 2° 차이)
  if (stage === 2) error = Math.min(error, 3_600 - error);
  const lost =
    stage === 0
      ? (2_000 * error) / answer // 오차율 1%마다 2점
      : stage === 2
        ? error * 2.5 // 1°마다 2.5점
        : error * 5; // 1%마다 5점
  return Math.max(0, Math.round(1_000 - lost));
}

/** 네 단계 평균 0~1000 (0.1% 단위) */
export function totalScore(board: EyeballBoard, play: EyeballPlay): number {
  const sum = play.answers.reduce<number>((s, v, i) => s + stageScore(board, i, v), 0);
  return Math.round(sum / STAGES.length);
}

export const rules = {
  config(): Record<string, never> {
    return {};
  },

  board(rng: Rng): EyeballBoard {
    const dots = makeDots(rng);
    const landing = {
      from: rng.int(40, 150),
      to: rng.int(550, 950),
      height: rng.int(250, 550),
      cut: rng.int(45, 60),
    };
    // 눈금처럼 바로 알 수 있는 값(90° 배수, 25·50·75%) 근처는 뺀다
    const target = pickWhere(rng, 20, 340, (n) => Math.min(n % 90, 90 - (n % 90)) >= 10);
    const dir = rng.pick(["cw", "ccw"] as const);
    const percent = pickWhere(rng, 5, 95, (n) => Math.min(n % 25, 25 - (n % 25)) >= 3);
    const len = rng.int(700, SIZE);
    return {
      dots,
      landing,
      angle: { target, dir },
      ratio: { target: percent, len },
    };
  },

  start(): EyeballPlay {
    return { answers: STAGES.map(() => null) };
  },

  move(_board: EyeballBoard, play: EyeballPlay, move: unknown, atMs: number): EyeballPlay {
    const m = accept(move, atMs);
    if (!m || play.answers[m.stage] !== null) return play;
    return { answers: play.answers.map((v, i) => (i === m.stage ? m.value : v)) };
  },

  /** 마지막 단계를 냈으면 더 할 것이 없다 (앞 단계를 놓쳤어도 돌아갈 수 없다) */
  done(_board: EyeballBoard, play: EyeballPlay) {
    return play.answers[STAGES.length - 1] !== null;
  },

  result(board: EyeballBoard, play: EyeballPlay) {
    return { value: totalScore(board, play) };
  },

  shared(): EyeballShared {
    return { submitted: STAGES.map(() => []) };
  },

  share(
    _board: EyeballBoard,
    shared: EyeballShared,
    who: PlayerSlot,
    move: unknown,
    atMs: number,
  ): EyeballShared {
    const m = accept(move, atMs);
    if (!m || shared.submitted[m.stage]!.includes(who.index)) return shared;
    return {
      submitted: shared.submitted.map((s, i) => (i === m.stage ? [...s, who.index] : s)),
    };
  },
} satisfies BoardRules<Record<string, never>, EyeballBoard, EyeballPlay, EyeballShared>;
