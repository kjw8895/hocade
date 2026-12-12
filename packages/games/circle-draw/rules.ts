// 원 그리기 규칙 (docs/GAMES.md "원 그리기", SPEC M5-100·Q135). 판형 + 공유 판 (ARCHITECTURE §5.2b·§7.2):
// 판 가운데 X를 감싸게 원을 한 번 그리고, 동그란 정도(%)가 높은 순. 그린 선(64점)은 각자의 play에 남겨 채점하고,
// 같은 선을 공유 판(paths)에도 적어 라운드가 끝난 뒤 공개에서 모두의 원을 그린다 (라운드 중에는 씬이 그리지 않는다).
// 결정적 순수 함수: 난수·시간을 쓰지 않는다. Phaser·DOM import 금지.
import type { BoardResult, BoardRules, PlayerId, PlayerSlot } from "@hocade/shared";

/** 판 좌표 0~1000 정수, 가운데 (500, 500) */
export const BOARD_SIZE = 1000;
export const CENTER = BOARD_SIZE / 2;
/** 화면 X 끝: 가운데에서 대각선으로 이 거리 */
export const X_TIP = 200;
/** 감싸기 판정 지점: X 끝의 80% (따라 그리다 조금 안쪽으로 들어가도 통과, SPEC Q135) */
export const X_JUDGE = 160;
/** 보내는 점 수 (선 길이를 따라 고르게 다시 찍는다) */
export const POINTS = 64;
/** 받는 점 수 하한 */
export const MIN_POINTS = 8;
/** 이보다 짧은 선(판 한 변의 5%)은 그냥 누른 것으로 보고 보내지 않는다 (씬) */
export const MIN_STROKE = BOARD_SIZE * 0.05;
/** 한 바퀴의 이 비율 이상 돌아야 한다 */
export const MIN_TURN = 0.9;
/** 반지름 흔들림 감점 배율: 100 × (1 − WOBBLE × 표준편차 ÷ 평균 반지름) */
export const WOBBLE = 2.2;
/** 끝 간격(끝 점과 처음 점 거리 ÷ 평균 반지름)이 이만큼까지는 감점 없음 */
export const GAP_FREE = 0.15;
/** 넘은 간격 비율 1당 감점(%) */
export const GAP_PENALTY = 30;
/** 점수 상한 99.9% (0.1% 단위 정수) */
export const MAX_VALUE = 999;
/** 선이 X에 이 거리 안으로 들어오면 건드린 것 (화면 알림, 판 좌표) */
export const X_TOUCH = 8;

/** 난이도가 없어 설정할 값이 없다 */
export type CircleDrawConfig = Record<string, never>;
/** 판은 늘 같다 (가운데 X) */
export type CircleDrawBoard = Record<string, never>;

export interface CircleDrawPlay {
  /** 받은 선: [x0, y0, x1, y1, …] 판 좌표 정수. 아직 안 그렸으면 null */
  path: number[] | null;
}

export interface CircleDrawShared {
  /** 참가자 id → 그 사람이 낸 선 (공개에 쓴다) */
  paths: Record<PlayerId, number[]>;
}

export type Point = readonly [number, number];

/** 0% 이유: X를 다 감싸지 않음, 한 바퀴를 다 돌지 않음 */
export type Miss = "enclose" | "turn";

export interface Grade {
  /** 0.1% 단위 정수 (873 = 87.3%) */
  value: number;
  miss: Miss | null;
  /** 가장 잘 맞는 원: 최소제곱 원의 중심과 그 중심에서 점까지 평균 거리 (화면의 초록 점선) */
  cx: number;
  cy: number;
  r: number;
}

/** 판정 지점 네 개 (가운데에서 대각선으로 X_JUDGE) */
const D = X_JUDGE / Math.SQRT2;
export const X_JUDGE_POINTS: readonly Point[] = [
  [CENTER - D, CENTER - D],
  [CENTER + D, CENTER - D],
  [CENTER + D, CENTER + D],
  [CENTER - D, CENTER + D],
];

/** 클라이언트가 보낸 수는 모양을 믿지 않는다. 8~64점, 판 안의 정수 좌표가 아니면 null */
export function parsePath(move: unknown): number[] | null {
  const path = (move as { path?: unknown } | null)?.path;
  if (!Array.isArray(path)) return null;
  if (path.length % 2 !== 0 || path.length < MIN_POINTS * 2 || path.length > POINTS * 2) {
    return null;
  }
  for (const v of path) {
    if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > BOARD_SIZE) return null;
  }
  return path as number[];
}

/** [x0, y0, x1, y1, …] → 점 목록 */
export function toPoints(path: readonly number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < path.length; i += 2) out.push([path[i]!, path[i + 1]!]);
  return out;
}

/** 선 길이 (판 좌표) */
export function strokeLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  }
  return total;
}

const clampCoord = (v: number) => Math.min(BOARD_SIZE, Math.max(0, Math.round(v)));

/**
 * 그린 선을 길이를 따라 고르게 n점으로 다시 찍는다 (처음·끝 점 포함). 판 좌표 정수로 반올림해 판 안으로 자른다.
 * 그리는 속도(포인터 이벤트 간격)와 상관없이 같은 모양이면 같은 점수가 나오게 한다
 */
export function resample(points: readonly Point[], n = POINTS): number[] {
  if (points.length === 0) return [];
  const total = strokeLength(points);
  const out: number[] = [];
  if (total === 0) {
    for (let i = 0; i < n; i++) out.push(clampCoord(points[0]![0]), clampCoord(points[0]![1]));
    return out;
  }
  let seg = 1;
  let walked = 0;
  for (let i = 0; i < n; i++) {
    const target = (total * i) / (n - 1);
    while (seg < points.length - 1) {
      const len = Math.hypot(
        points[seg]![0] - points[seg - 1]![0],
        points[seg]![1] - points[seg - 1]![1],
      );
      if (walked + len >= target) break;
      walked += len;
      seg += 1;
    }
    const a = points[seg - 1]!;
    const b = points[seg]!;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = len === 0 ? 0 : Math.min(1, Math.max(0, (target - walked) / len));
    out.push(clampCoord(a[0] + (b[0] - a[0]) * t), clampCoord(a[1] + (b[1] - a[1]) * t));
  }
  return out;
}

/** 점이 다각형(끝 점과 처음 점을 이어 닫는다) 안에 있나 (반직선 교차 수) */
export function inside(p: Point, polygon: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** 중심 기준으로 선이 돈 각도 (바퀴 수, 방향 무관) */
function turns(points: readonly Point[], cx: number, cy: number): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    let d =
      Math.atan2(points[i]![1] - cy, points[i]![0] - cx) -
      Math.atan2(points[i - 1]![1] - cy, points[i - 1]![0] - cx);
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    sum += d;
  }
  return Math.abs(sum) / (2 * Math.PI);
}

/**
 * 점들에 가장 잘 맞는 원의 중심 (최소제곱 원 맞추기, Kåsa). 점 간격이나 겹친 끝 점에 끌려가지 않는다.
 * 점이 한 줄로 늘어서 원을 정할 수 없으면 점들의 평균
 */
export function fitCenter(points: readonly Point[]): { cx: number; cy: number } {
  const n = points.length || 1;
  let mx = 0;
  let my = 0;
  for (const [x, y] of points) {
    mx += x;
    my += y;
  }
  mx /= n;
  my /= n;
  // 평균을 원점으로 옮겨 계산한다 (숫자가 커지지 않게)
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxz = 0;
  let syz = 0;
  for (const [px, py] of points) {
    const x = px - mx;
    const y = py - my;
    const z = x * x + y * y;
    sxx += x * x;
    sxy += x * y;
    syy += y * y;
    sxz += x * z;
    syz += y * z;
  }
  // 옮긴 좌표에서 Σx = Σy = 0이라 F와 떨어져 2×2로 풀린다: [sxx sxy; sxy syy]·[a b] = [sxz syz] / 2
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-6 * (sxx + syy + 1) ** 2) return { cx: mx, cy: my };
  const a = (sxz * syy - syz * sxy) / (2 * det);
  const b = (syz * sxx - sxz * sxy) / (2 * det);
  return { cx: mx + a, cy: my + b };
}

/** 점수 매기기 (docs/GAMES.md "원 그리기 › 점수"). 서버 채점과 화면 점수가 같은 함수다 */
export function grade(path: readonly number[]): Grade {
  const points = toPoints(path);
  const n = points.length || 1;
  const { cx, cy } = fitCenter(points);
  const radii = points.map(([x, y]) => Math.hypot(x - cx, y - cy));
  const r = radii.reduce((a, b) => a + b, 0) / n;
  const base = { cx, cy, r };
  if (points.length < 3 || !X_JUDGE_POINTS.every((p) => inside(p, points))) {
    return { value: 0, miss: "enclose", ...base };
  }
  if (turns(points, cx, cy) < MIN_TURN) return { value: 0, miss: "turn", ...base };
  const sd = Math.sqrt(radii.reduce((a, b) => a + (b - r) ** 2, 0) / n);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const gap = Math.hypot(last[0] - first[0], last[1] - first[1]) / r;
  const score = 100 * (1 - (WOBBLE * sd) / r) - Math.max(0, gap - GAP_FREE) * GAP_PENALTY;
  // 0.1% 아래는 버린다. 1e-9는 87.3 × 10 = 872.9999… 같은 소수 오차를 막는다
  const value = Math.min(MAX_VALUE, Math.max(0, Math.floor(score * 10 + 1e-9)));
  return { value, miss: null, ...base };
}

/** 점에서 선분까지 거리 */
function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
}

/** 두 선분이 엇갈리나 */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** X의 판정 부분 두 막대 (가운데를 지나는 대각선, 끝은 X_JUDGE 지점) */
const X_ARMS: readonly (readonly [Point, Point])[] = [
  [X_JUDGE_POINTS[0]!, X_JUDGE_POINTS[2]!],
  [X_JUDGE_POINTS[1]!, X_JUDGE_POINTS[3]!],
];

/** 선분 a-b가 X의 판정 부분을 건드리나 (그리는 중 X를 빨갛게 바꾸는 화면 알림) */
export function touchesX(a: Point, b: Point): boolean {
  return X_ARMS.some(
    ([c, d]) =>
      crosses(a, b, c, d) ||
      distToSegment(a, c, d) <= X_TOUCH ||
      distToSegment(b, c, d) <= X_TOUCH ||
      distToSegment(c, a, b) <= X_TOUCH ||
      distToSegment(d, a, b) <= X_TOUCH,
  );
}

export const rules = {
  config(): CircleDrawConfig {
    return {};
  },

  board(): CircleDrawBoard {
    return {};
  },

  start(): CircleDrawPlay {
    return { path: null };
  },

  /** 첫 선 하나만 받는다. 모양이 이상한 선과 그 뒤의 수는 무시 */
  move(_board: CircleDrawBoard, play: CircleDrawPlay, move: unknown): CircleDrawPlay {
    if (play.path !== null) return play;
    const path = parsePath(move);
    return path === null ? play : { path };
  },

  /** 그렸으면 끝 (manifest allDoneEndSec, SPEC M5-69) */
  done(_board: CircleDrawBoard, play: CircleDrawPlay): boolean {
    return play.path !== null;
  },

  /** 동그란 정도. 안 그리면 탈락(공동 꼴찌, "안 그렸어요") */
  result(_board: CircleDrawBoard, play: CircleDrawPlay): BoardResult {
    if (play.path === null) return { value: 0, eliminated: true };
    return { value: grade(play.path).value };
  },

  shared(): CircleDrawShared {
    return { paths: {} };
  },

  /** move와 같은 조건(첫 선 하나, 모양 확인)으로 공유 판에 적는다 */
  share(
    _board: CircleDrawBoard,
    shared: CircleDrawShared,
    who: PlayerSlot,
    move: unknown,
  ): CircleDrawShared {
    if (shared.paths[who.id] !== undefined) return shared;
    const path = parsePath(move);
    return path === null ? shared : { paths: { ...shared.paths, [who.id]: path } };
  },
} satisfies BoardRules<CircleDrawConfig, CircleDrawBoard, CircleDrawPlay, CircleDrawShared>;
