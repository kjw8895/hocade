// 도형 맞추기 칸 (docs/GAMES.md "도형 맞추기", SPEC M5-93). 칸 종류마다 다른 부분(좌표, 이웃, 회전, 평행 이동,
// 화면 좌표)을 여기 한 곳에 둔다. 규칙(rules.ts)과 씬(scene.ts)은 Grid를 통해서만 칸을 다룬다.
// 결정적 순수 함수, 정수 연산만 (화면 좌표 함수만 실수). Phaser·DOM import 금지.
//
// 칸 = 정수 두 개 [a, b].
// - 사각형: [열, 줄]. 화면에서 오른쪽이 열 +, 아래쪽이 줄 +
// - 삼각형: 무게중심 좌표 [p, q]. 삼각 격자의 꼭짓점 v(i, j) = i·e1 + j·e2 (e1 = 오른쪽, e2 = 오른쪽 위 60도)에서
//   위를 향한 삼각형 (i, j)의 무게중심은 (i + 1/3, j + 1/3), 아래를 향한 삼각형은 (i + 2/3, j + 2/3)이다. 3배 한 값을 쓴다.
//   p ≡ q (mod 3)이고 p mod 3이 1이면 위를 향한 삼각형, 2면 아래를 향한 삼각형이다.
//   60도 회전은 정수 행렬이고 회전하면 위·아래가 바뀐다. 평행 이동은 격자 벡터(3의 배수)만 쓴다

export type Cell = readonly [number, number];
export type GridKind = "square" | "tri";

export interface Grid {
  kind: GridKind;
  /** 한 바퀴 회전 수 (사각형 4, 삼각형 6) */
  rotations: number;
  /** 틀 칸 (사각형: size×size, 삼각형: 한 변 size칸인 육각형). 정해진 순서 */
  frame(size: number): Cell[];
  /** 변을 맞댄 이웃 */
  neighbors(c: Cell): Cell[];
  /** 화면에서 시계 방향 한 칸 회전 (원점 기준) */
  rotate(c: Cell): Cell;
  /** 격자 한 칸 단위 평행 이동 (dx, dy는 정수) */
  shift(c: Cell, dx: number, dy: number): Cell;
  /** 칸이 놓인 격자 위치 (평행 이동 단위). 모양 정규화에 쓴다 */
  origin(c: Cell): Cell;
  /** 칸 꼭짓점 (한 변 길이 1, 화면 좌표: 오른쪽 x+, 아래쪽 y+) */
  corners(c: Cell): { x: number; y: number }[];
  /** 칸 가운데 (화면 좌표, 한 변 길이 1) */
  center(c: Cell): { x: number; y: number };
}

const SQRT3_2 = Math.sqrt(3) / 2;

export const square: Grid = {
  kind: "square",
  rotations: 4,
  frame(size) {
    const out: Cell[] = [];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out.push([x, y]);
    return out;
  },
  neighbors: ([x, y]) => [
    [x, y - 1],
    [x + 1, y],
    [x, y + 1],
    [x - 1, y],
  ],
  // 화면 좌표(아래쪽 y+)에서 (x, y) → (-y, x)는 시계 방향 90도: 오른쪽 (1, 0) → 아래 (0, 1)
  rotate: ([x, y]) => [-y || 0, x],
  shift: ([x, y], dx, dy) => [x + dx, y + dy],
  origin: (c) => c,
  corners: ([x, y]) => [
    { x, y },
    { x: x + 1, y },
    { x: x + 1, y: y + 1 },
    { x, y: y + 1 },
  ],
  center: ([x, y]) => ({ x: x + 0.5, y: y + 0.5 }),
};

/** 삼각형 칸이 위를 향하나 (p mod 3 = 1) */
export function isUp([p]: Cell): boolean {
  return mod(p, 3) === 1;
}

/** 격자 좌표 (i, j)를 화면 좌표로 (e2가 화면 위쪽으로 가도록 y를 뒤집는다) */
function triPoint(i: number, j: number) {
  return { x: i + j / 2, y: -j * SQRT3_2 };
}

export const tri: Grid = {
  kind: "tri",
  rotations: 6,
  frame(size) {
    // 꼭짓점 (0, 0)을 가운데로 한 육각형: 무게중심 (u, v)가 |u| < size, |v| < size, |u + v| < size
    const out: Cell[] = [];
    const lim = 3 * size;
    for (let q = lim; q > -lim; q--) {
      for (let p = -lim; p < lim; p++) {
        const m = mod(p, 3);
        if (m === 0 || mod(q, 3) !== m) continue;
        if (Math.abs(p + q) < lim) out.push([p, q]);
      }
    }
    return out;
  },
  neighbors: ([p, q]) =>
    isUp([p, q])
      ? [
          [p + 1, q + 1],
          [p - 2, q + 1],
          [p + 1, q - 2],
        ]
      : [
          [p - 1, q - 1],
          [p + 2, q - 1],
          [p - 1, q + 2],
        ],
  // 수학 좌표의 반시계 60도는 e1 → e2, e2 → e2 − e1: (p, q) → (−q, p + q). 화면은 y를 뒤집어 그리므로 보이는 방향도
  // 반시계다. 화면 시계 방향은 그 역: (p, q) → (p + q, −p)
  rotate: ([p, q]) => [p + q, -p || 0],
  shift: ([p, q], dx, dy) => [p + 3 * dx, q + 3 * dy],
  origin: ([p, q]) => [Math.floor(p / 3), Math.floor(q / 3)],
  corners(c) {
    const [i, j] = tri.origin(c);
    return isUp(c)
      ? [triPoint(i, j), triPoint(i + 1, j), triPoint(i, j + 1)]
      : [triPoint(i + 1, j), triPoint(i + 1, j + 1), triPoint(i, j + 1)];
  },
  center: ([p, q]) => ({ x: (p + q / 2) / 3, y: (-q * SQRT3_2) / 3 }),
};

export const GRIDS: Record<GridKind, Grid> = { square, tri };

function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** 칸을 정수 하나로 (집합·표 열쇠). 좌표는 ±500 안이다 */
export function key([a, b]: Cell): number {
  return (a + 512) * 1024 + (b + 512);
}

/** 모양을 원점으로 옮긴다: 격자 위치(origin)의 최솟값이 (0, 0)이 되게. 칸 순서는 정렬해 둔다 */
export function normalize(g: Grid, shape: readonly Cell[]): Cell[] {
  let mx = Infinity;
  let my = Infinity;
  for (const c of shape) {
    const [x, y] = g.origin(c);
    if (x < mx) mx = x;
    if (y < my) my = y;
  }
  return shape.map((c) => g.shift(c, -mx, -my)).sort(byCell);
}

/** 칸 정렬 순서 (두 번째 좌표, 다음 첫 번째 좌표). 결정적이기만 하면 된다 */
export function byCell(a: Cell, b: Cell): number {
  return a[1] - b[1] || a[0] - b[0];
}

/** k번 시계 방향으로 돌린 뒤 원점으로 */
export function turn(g: Grid, shape: readonly Cell[], k: number): Cell[] {
  let out: Cell[] = shape.slice();
  for (let t = mod(k, g.rotations); t > 0; t--) out = out.map((c) => g.rotate(c));
  return normalize(g, out);
}

/** 모양 비교용 글자 (원점으로 옮긴 뒤 칸 목록) */
export function shapeKey(g: Grid, shape: readonly Cell[]): string {
  return normalize(g, shape)
    .map((c) => `${c[0]},${c[1]}`)
    .join(" ");
}

/** 돌려도 같은 모양이면 같은 값 (같은 모양 조각을 거를 때 쓴다) */
export function canonicalKey(g: Grid, shape: readonly Cell[]): string {
  let best = "";
  for (let k = 0; k < g.rotations; k++) {
    const s = shapeKey(g, turn(g, shape, k));
    if (best === "" || s < best) best = s;
  }
  return best;
}

/** 조각을 방향 r, 위치 (x, y)에 놓았을 때 칸들 */
export function place(g: Grid, shape: readonly Cell[], r: number, x: number, y: number): Cell[] {
  return turn(g, shape, r).map((c) => g.shift(c, x, y));
}

/**
 * 막대 조각인가: 칸이 모두 한 줄에 있다.
 * 사각형은 같은 열이나 같은 줄, 삼각형은 세 방향 띠(같은 i, 같은 j, 같은 i + j 띠) 중 하나에 다 들어간다
 */
export function isBar(g: Grid, shape: readonly Cell[]): boolean {
  const same = (f: (c: Cell) => number) => shape.every((c) => f(c) === f(shape[0]!));
  if (g.kind === "square") return same((c) => c[0]) || same((c) => c[1]);
  return (
    same((c) => Math.floor(c[0] / 3)) ||
    same((c) => Math.floor(c[1] / 3)) ||
    same((c) => Math.floor((c[0] + c[1] - 1) / 3))
  );
}
