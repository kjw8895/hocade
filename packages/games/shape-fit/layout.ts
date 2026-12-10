// 도형 맞추기 화면 배치 (SPEC M5-93). 씬과 E2E가 같은 좌표를 쓰도록 Phaser 없이 순수 함수로 둔다.
// 디자인 해상도 720×960 (manifest.stageAspect "3:4", ADR-49). 위쪽은 판, 아래쪽은 보관함이다.
// 칸 좌표의 화면 위치 = (ox + 단위 x × u, oy + 단위 y × u). 단위는 grid.ts의 corners·center (한 변 길이 1).
import { type Cell, type Grid, turn } from "./grid";
import {
  fits,
  gridOf,
  pieceCells,
  type Placement,
  type ShapeFitBoard,
  type ShapeFitPlay,
} from "./rules";

export const W = 720;
export const H = 960;
/** 여백: 위, 양옆(판), 판과 보관함 사이, 아래. 칸 한 변의 최대 길이 */
export const PAD = { top: 24, side: 40, gap: 36, bottom: 16, maxUnit: 110 } as const;
/** 보관함: 한 줄 최대 4칸, 최대 3줄. 보관함 상자는 칸들보다 TRAY.inset만큼 넓다 */
export const TRAY = { left: 12, right: 708, cols: 4, maxRows: 3, inset: 12 } as const;
/** 보관함 한 칸은 가장 큰 조각(모든 방향)보다 이만큼 크다 */
const SLOT_ROOM = 1.12;
/** 놓은 자리가 맞는 자리에서 이 거리(칸 한 변 대비) 안이면 붙는다 */
export const SNAP = 0.75;

export interface BoardLayout {
  /** 칸 한 변 (px). 판과 보관함 조각이 같다 (2026-12-10 사용자 결정: 끌 때 크기가 바뀌면 이질감이 든다) */
  u: number;
  ox: number;
  oy: number;
  /** 보관함 상자 (그리기, 이 위쪽 경계 아래로 놓으면 판에서 뺀다) */
  tray: { top: number; bottom: number; left: number; right: number };
  /** 보관함 칸: 줄 수, 한 줄 칸 수, 칸 크기, 칸들이 시작하는 y */
  slot: { rows: number; perRow: number; w: number; h: number; top: number };
}

export interface Point {
  x: number;
  y: number;
}

/** 칸들의 가운데 평균 (단위 좌표). 조각을 돌리고 끄는 기준점 */
export function pivotOf(g: Grid, cells: readonly Cell[]): Point {
  let x = 0;
  let y = 0;
  for (const c of cells) {
    const p = g.center(c);
    x += p.x;
    y += p.y;
  }
  return { x: x / cells.length, y: y / cells.length };
}

/**
 * 판 배치: 판과 보관함 조각을 같은 크기로 그린다. 칸 한 변 u는 아래가 모두 들어가는 가장 큰 값이다.
 * - 목표 모양이 가로로 들어간다
 * - 보관함 한 줄(최대 4칸)이 가로로 들어간다. 한 칸은 가장 큰 조각이 어느 방향으로 돌아도 들어가는 크기
 * - 세로로 판 + 보관함 줄들이 들어간다
 * 보관함 줄 수(1~3)는 u가 가장 커지는 쪽을 고른다 (조각 4개면 한 줄 4칸보다 두 줄 2칸이 긴 막대에 유리하다)
 * 남는 세로 공간은 판 영역에 준다. 판은 판 영역 가운데, 보관함은 아래에 붙는다
 */
export function boardLayout(board: ShapeFitBoard): BoardLayout {
  const g = gridOf(board);
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const c of board.target) {
    for (const p of g.corners(c)) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  const bw = maxX - minX;
  const bh = maxY - minY;
  // 기준점에서 가로·세로로 가장 먼 꼭짓점의 두 배 (모든 조각, 모든 방향) → 보관함 한 칸 크기 (단위)
  let spanW = 0;
  let spanH = 0;
  for (const piece of board.pieces) {
    for (let r = 0; r < g.rotations; r++) {
      const cells = turn(g, piece, r);
      const pv = pivotOf(g, cells);
      for (const c of cells) {
        for (const p of g.corners(c)) {
          spanW = Math.max(spanW, 2 * Math.abs(p.x - pv.x));
          spanH = Math.max(spanH, 2 * Math.abs(p.y - pv.y));
        }
      }
    }
  }
  const count = board.pieces.length;
  const slotW = spanW * SLOT_ROOM;
  const slotH = spanH * SLOT_ROOM;
  const unitFor = (rows: number) =>
    Math.min(
      (W - 2 * PAD.side) / bw,
      (TRAY.right - TRAY.left - 2 * TRAY.inset) / (Math.ceil(count / rows) * slotW),
      (H - PAD.top - PAD.gap - PAD.bottom - 2 * TRAY.inset) / (bh + rows * slotH),
      PAD.maxUnit,
    );
  let rows = Math.ceil(count / TRAY.cols);
  for (let r = rows + 1; r <= TRAY.maxRows; r++) if (unitFor(r) > unitFor(rows)) rows = r;
  const perRow = Math.ceil(count / rows);
  const u = unitFor(rows);
  const slotTop = H - PAD.bottom - TRAY.inset - rows * slotH * u;
  const tray = {
    top: slotTop - TRAY.inset,
    bottom: H - PAD.bottom,
    left: TRAY.left,
    right: TRAY.right,
  };
  // 판 영역: 위 여백부터 보관함 위 간격까지. 그 가운데에 판
  const areaTop = PAD.top;
  const areaH = tray.top - PAD.gap - areaTop;
  const ox = W / 2 - (bw * u) / 2 - minX * u;
  const oy = areaTop + (areaH - bh * u) / 2 - minY * u;
  // 칸 가로는 보관함 너비를 한 줄 칸 수로 나눈다 (조각 사이가 넉넉하게)
  const w = (TRAY.right - TRAY.left - 2 * TRAY.inset) / perRow;
  return {
    u,
    ox,
    oy,
    tray,
    slot: { rows, perRow, w, h: slotH * u, top: slotTop },
  };
}

/** 보관함 칸 가운데 (조각 i). 위 줄부터 perRow개씩 채우고 줄마다 가운데 맞춤 */
export function slotCenter(L: BoardLayout, i: number, count: number): Point {
  const { rows, perRow, w, h, top } = L.slot;
  const row = Math.floor(i / perRow);
  const inRow = row === rows - 1 ? count - perRow * (rows - 1) : perRow;
  const col = i - row * perRow;
  const left = (TRAY.left + TRAY.right) / 2 - (inRow * w) / 2;
  return { x: left + (col + 0.5) * w, y: top + (row + 0.5) * h };
}

/** 보관함 칸 (누르기·끌기 판정 영역) */
export function slotRect(L: BoardLayout, i: number, count: number) {
  const c = slotCenter(L, i, count);
  return { x: c.x - L.slot.w / 2, y: c.y - L.slot.h / 2, w: L.slot.w, h: L.slot.h };
}

/** 단위 좌표 → 화면 */
export function toScreen(L: BoardLayout, p: Point): Point {
  return { x: L.ox + p.x * L.u, y: L.oy + p.y * L.u };
}

/** 판에 놓인 조각의 기준점 (화면) */
export function placedPivot(board: ShapeFitBoard, L: BoardLayout, p: number, pl: Placement): Point {
  return toScreen(L, pivotOf(gridOf(board), pieceCells(board, p, pl)));
}

/**
 * 기준점을 화면 pt에 둔 조각 p(방향 r)를 붙일 자리. 가까운 격자 위치를 둘러보고 놓을 수 있는(목표 모양 안, 겹치지 않음)
 * 자리 중 가장 가까운 곳. SNAP 거리 밖이면 null
 */
export function snap(
  board: ShapeFitBoard,
  play: Pick<ShapeFitPlay, "at">,
  L: BoardLayout,
  p: number,
  r: number,
  pt: Point,
): Placement | null {
  const g = gridOf(board);
  const base = pivotOf(g, turn(g, board.pieces[p]!, r));
  const want = { x: (pt.x - L.ox) / L.u, y: (pt.y - L.oy) / L.u };
  // 격자 한 칸 이동의 단위 좌표: 사각형 (1, 0)·(0, 1), 삼각형 (1, 0)·(1/2, −√3/2)
  const ex = g.center(g.shift([1, 1], 1, 0));
  const ey = g.center(g.shift([1, 1], 0, 1));
  const o = g.center([1, 1]);
  const e1 = { x: ex.x - o.x, y: ex.y - o.y };
  const e2 = { x: ey.x - o.x, y: ey.y - o.y };
  // want − base = dx·e1 + dy·e2 를 풀어 어림값을 얻고 둘레를 본다
  const tx = want.x - base.x;
  const ty = want.y - base.y;
  const det = e1.x * e2.y - e2.x * e1.y;
  const dx0 = Math.round((tx * e2.y - ty * e2.x) / det);
  const dy0 = Math.round((e1.x * ty - e1.y * tx) / det);
  let best: Placement | null = null;
  let bestD = SNAP;
  for (let dy = dy0 - 2; dy <= dy0 + 2; dy++) {
    for (let dx = dx0 - 2; dx <= dx0 + 2; dx++) {
      const d = Math.hypot(
        base.x + dx * e1.x + dy * e2.x - want.x,
        base.y + dx * e1.y + dy * e2.y - want.y,
      );
      if (d > bestD) continue;
      const pl: Placement = [r, dx, dy];
      if (!fits(board, play, p, pl)) continue;
      best = pl;
      bestD = d;
    }
  }
  return best;
}
