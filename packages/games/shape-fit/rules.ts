// 도형 맞추기 규칙 (docs/GAMES.md "도형 맞추기", SPEC Q127·Q128). 판형 (ARCHITECTURE §5.2b).
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
// 판 생성은 정수 연산만 쓴다: 다시 뽑는 횟수(= rng 소비)가 서버·브라우저에서 같아야 한다 (ADR-20).
// 풀이 세기도 탐색 횟수 상한(maxNodes)을 정수로 세므로 서버·브라우저가 같은 판을 고른다.
//
// 칸 종류마다 다른 부분은 grid.ts에 있다. 조각 모양(pieces)은 보관함에 처음 놓이는 방향(r = 0)이고,
// 판에 놓기는 [방향 r, 격자 위치 x, y]다: place(grid, 모양, r, x, y).
//
// 풀 수 없는 판은 나오지 않는다: 목표 모양을 조각으로 나눈 뒤 조각을 돌리기만 하므로 answer대로 놓으면 늘 다 찬다.
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import {
  byCell,
  canonicalKey,
  type Cell,
  GRIDS,
  type Grid,
  type GridKind,
  isBar,
  key,
  place,
  shapeKey,
  turn,
} from "./grid";
import { manifest, type ShapeFitDifficulty } from "./manifest";

export interface ShapeFitConfig {
  /** 사각형 틀 한 변 (칸) */
  squareSize: number;
  /** 삼각형 틀(육각형) 한 변 (칸) */
  triSize: number;
  /** 삼각형 칸이 나올 확률 (백분율, 정수) */
  triPct: number;
  /** 목표 모양 칸 수 */
  cells: number;
  /** 조각 수 [최소, 최대] */
  pieces: readonly [number, number];
  /** 조각 하나의 칸 수 [최소, 최대] */
  pieceSize: readonly [number, number];
  /** 풀이가 이보다 많은 판은 다시 만든다 */
  maxSolutions: number;
  /** 풀이 세기 탐색 횟수 상한. 넘으면 풀이가 많은 판으로 본다 */
  maxNodes: number;
  /** 다시 만드는 최대 횟수. 넘으면 그중 기준에 가장 가까운 판 */
  maxTries: number;
}

// 판 생성 값 (SPEC Q128, 2026-12-10 사용자 결정. 판 보기 /dev/shape-fit/boards로 확인, M5-94)
export const CONFIGS = {
  normal: {
    squareSize: 6,
    triSize: 3,
    triPct: 50,
    cells: 18,
    pieces: [4, 4],
    pieceSize: [4, 5],
    maxSolutions: 16,
    maxNodes: 20_000,
    maxTries: 64,
  },
  hard: {
    squareSize: 7,
    triSize: 3,
    triPct: 50,
    cells: 28,
    // 5개 고정 (처음 5~6개, 매우 어려움 6~7개와 겹치지 않게 2026-12-11 고정, SPEC M10-47-5)
    pieces: [5, 5],
    pieceSize: [4, 6],
    maxSolutions: 8,
    maxNodes: 20_000,
    maxTries: 64,
  },
  // 보통과 어려움 사이 차이만큼 더 (SPEC Q131). 풀이 수 상한은 같은 비율(절반)로 줄인다.
  // 조각은 6~7개 (처음 6~8개는 플레이해 보니 어려워 줄였다). 어려움은 5개라 겹치지 않는다 (SPEC M10-47-5)
  "very-hard": {
    squareSize: 8,
    triSize: 3,
    triPct: 50,
    cells: 38,
    pieces: [6, 7],
    pieceSize: [4, 7],
    maxSolutions: 4,
    maxNodes: 20_000,
    maxTries: 64,
  },
} as const satisfies Record<ShapeFitDifficulty, ShapeFitConfig>;

/** 판에 놓인 조각: [방향, 격자 x, 격자 y] */
export type Placement = readonly [number, number, number];

export interface ShapeFitBoard {
  grid: GridKind;
  /** 목표 모양 칸 */
  target: Cell[];
  /** 조각 모양 (보관함의 처음 방향 r = 0, 원점으로 옮긴 칸) */
  pieces: Cell[][];
  /** 정답 배치 (조각마다). 테스트·E2E·데모 해답용 */
  answer: Placement[];
  /** 센 풀이 수 (maxSolutions + 1에서 멈춘다. 탐색 상한을 넘으면 -1). 생성 기준 확인·측정용 (SPEC M5-94) */
  solutions: number;
}

export interface ShapeFitPlay {
  /** 조각마다 판에 놓인 자리. 보관함에 있으면 null */
  at: (Placement | null)[];
  /** 다 채운 시각(라운드 시작 기준 ms). 못 채웠으면 null */
  doneAt: number | null;
}

export function gridOf(board: Pick<ShapeFitBoard, "grid">): Grid {
  return GRIDS[board.grid];
}

/** 조각 p를 pl 자리에 놓았을 때 칸 */
export function pieceCells(board: ShapeFitBoard, p: number, pl: Placement): Cell[] {
  return place(gridOf(board), board.pieces[p]!, pl[0], pl[1], pl[2]);
}

/** 조각 p를 pl에 놓을 수 있나: 칸이 모두 목표 모양 안이고 다른 놓인 조각과 겹치지 않는다 (p 자신은 빼고 본다) */
export function fits(
  board: ShapeFitBoard,
  play: Pick<ShapeFitPlay, "at">,
  p: number,
  pl: Placement,
): boolean {
  const inTarget = new Set(board.target.map(key));
  const taken = new Set<number>();
  play.at.forEach((other, i) => {
    if (i === p || other === null) return;
    for (const c of pieceCells(board, i, other)) taken.add(key(c));
  });
  return pieceCells(board, p, pl).every((c) => inTarget.has(key(c)) && !taken.has(key(c)));
}

/** 정답대로 놓는 수 (테스트·E2E·데모 해답) */
export function solution(board: ShapeFitBoard): { p: number; r: number; x: number; y: number }[] {
  return board.answer.map(([r, x, y], p) => ({ p, r, x, y }));
}

// ── 판 생성 ─────────────────────────────────────────────

/** 이어져 있고 구멍이 없고 오목한 곳이 있는 목표 모양을 틀 안에서 키운다. 기준을 못 맞추면 null */
function growTarget(rng: Rng, g: Grid, frame: readonly Cell[], size: number): Cell[] | null {
  const inFrame = new Set(frame.map(key));
  const region = new Map<number, Cell>();
  const first = rng.pick(frame);
  region.set(key(first), first);
  while (region.size < size) {
    // 이미 붙은 칸과 많이 맞닿은 칸일수록 잘 뽑힌다 (맞닿은 변마다 한 번씩 후보에 넣는다): 덩어리진 모양
    const frontier: Cell[] = [];
    for (const c of region.values()) {
      for (const n of g.neighbors(c)) {
        const k = key(n);
        if (inFrame.has(k) && !region.has(k)) frontier.push(n);
      }
    }
    if (frontier.length === 0) return null;
    const pick = rng.pick(frontier);
    region.set(key(pick), pick);
  }
  const cells = [...region.values()].sort((a, b) => key(a) - key(b));
  if (hasHole(g, frame, region)) return null;
  // 오목한 곳: 모양 밖인데 모양과 두 변 이상 맞닿은 칸이 2개 이상 (꽉 찬 사각형·육각형 같은 모양을 거른다)
  const notches = new Set<number>();
  for (const c of cells) {
    for (const n of g.neighbors(c)) {
      const k = key(n);
      if (region.has(k) || notches.has(k)) continue;
      if (g.neighbors(n).filter((m) => region.has(key(m))).length >= 2) notches.add(k);
    }
  }
  return notches.size >= 2 ? cells : null;
}

/** 모양 밖 틀 칸 중 틀 가장자리(틀 밖 이웃이 있는 칸)까지 모양을 지나지 않고 못 가는 칸이 있으면 구멍 */
function hasHole(g: Grid, frame: readonly Cell[], region: ReadonlyMap<number, Cell>): boolean {
  const inFrame = new Set(frame.map(key));
  const seen = new Set<number>();
  const queue: Cell[] = [];
  for (const c of frame) {
    const k = key(c);
    if (region.has(k)) continue;
    if (g.neighbors(c).some((n) => !inFrame.has(key(n)))) {
      seen.add(k);
      queue.push(c);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    for (const n of g.neighbors(queue[head]!)) {
      const k = key(n);
      if (!inFrame.has(k) || region.has(k) || seen.has(k)) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return frame.some((c) => !region.has(key(c)) && !seen.has(key(c)));
}

/**
 * 목표 모양을 조각으로 나눈다. 조각 크기를 먼저 정하고(합이 목표 모양 칸 수), 남은 칸 중 이웃이 가장 적은 칸(가장자리·구석)에서
 * 조각을 하나씩 키워 떼어 낸다. 조각에 많이 맞닿은 칸일수록 잘 붙어 조각이 덩어리진다.
 * 떼어 낸 뒤 남은 칸이 끊겨 최소 크기보다 작은 덩어리가 생기거나, 조각을 다 못 키우면 null
 */
function partition(
  rng: Rng,
  g: Grid,
  target: readonly Cell[],
  count: number,
  [minSize, maxSize]: readonly [number, number],
): Cell[][] | null {
  // 조각 크기: 모두 최소에서 시작해 남는 칸을 무작위로 나눠 준다 (최대를 넘지 않게)
  const sizes = new Array<number>(count).fill(minSize);
  let extra = target.length - count * minSize;
  if (extra < 0 || extra > count * (maxSize - minSize)) return null;
  while (extra > 0) {
    const i = rng.int(0, count - 1);
    if (sizes[i]! >= maxSize) continue;
    sizes[i]! += 1;
    extra -= 1;
  }
  const free = new Map<number, Cell>(target.map((c) => [key(c), c]));
  const freeNeighbors = (c: Cell) => g.neighbors(c).filter((n) => free.has(key(n))).length;
  const pieces: Cell[][] = [];
  for (const size of sizes) {
    let fewest = Number.POSITIVE_INFINITY;
    let seeds: Cell[] = [];
    for (const c of free.values()) {
      const n = freeNeighbors(c);
      if (n < fewest) {
        fewest = n;
        seeds = [c];
      } else if (n === fewest) seeds.push(c);
    }
    const seed = rng.pick(seeds);
    const piece = [seed];
    const mine = new Set([key(seed)]);
    free.delete(key(seed));
    while (piece.length < size) {
      const frontier: Cell[] = [];
      for (const c of piece) {
        for (const n of g.neighbors(c)) if (free.has(key(n))) frontier.push(n);
      }
      if (frontier.length === 0) return null;
      const c = rng.pick(frontier);
      free.delete(key(c));
      mine.add(key(c));
      piece.push(c);
    }
    pieces.push(piece);
    // 남은 칸의 덩어리가 최소 크기보다 작으면 더 나눌 수 없다
    const seen = new Set<number>();
    for (const c of free.values()) {
      if (seen.has(key(c))) continue;
      let n = 0;
      const queue = [c];
      seen.add(key(c));
      for (let head = 0; head < queue.length; head++) {
        n += 1;
        for (const m of g.neighbors(queue[head]!)) {
          const k = key(m);
          if (free.has(k) && !seen.has(k)) {
            seen.add(k);
            queue.push(m);
          }
        }
      }
      if (n < minSize) return null;
    }
  }
  return pieces;
}

/**
 * 풀이 수를 limit개까지 센다 (조각을 모두 써서 목표 모양을 빈틈없이 채우는 배치. 같은 모양 조각은 두지 않으므로
 * 조각끼리 자리만 바꾼 풀이는 없다). 탐색 횟수가 maxNodes를 넘으면 -1.
 * 빈 칸 중 순서상 맨 앞 칸을 덮는 조각·방향·위치만 시도한다
 */
export function countSolutions(
  g: Grid,
  target: readonly Cell[],
  pieces: readonly (readonly Cell[])[],
  limit: number,
  maxNodes: number,
): number {
  const index = new Map<number, number>();
  target.forEach((c, i) => index.set(key(c), i));
  // cover[p][i] = 조각 p를 칸 i를 덮게 놓는 방법들 (칸 번호 목록)
  const cover: number[][][][] = pieces.map((shape) => {
    const byCell: number[][][] = target.map(() => []);
    const seenShape = new Set<string>();
    const seenPlace = new Set<string>();
    for (let r = 0; r < g.rotations; r++) {
      const rot = turn(g, shape, r);
      const sk = shapeKey(g, rot);
      if (seenShape.has(sk)) continue;
      seenShape.add(sk);
      const anchor = rot[0]!;
      const [ax, ay] = g.origin(anchor);
      for (const t of target) {
        const [tx, ty] = g.origin(t);
        const dx = tx - ax;
        const dy = ty - ay;
        const moved = g.shift(anchor, dx, dy);
        if (moved[0] !== t[0] || moved[1] !== t[1]) continue; // 삼각형: 위·아래 방향이 다르다
        const idx: number[] = [];
        for (const c of rot) {
          const i = index.get(key(g.shift(c, dx, dy)));
          if (i === undefined) break;
          idx.push(i);
        }
        if (idx.length !== rot.length) continue;
        idx.sort((a, b) => a - b);
        const pk = idx.join(",");
        if (seenPlace.has(pk)) continue;
        seenPlace.add(pk);
        for (const i of idx) byCell[i]!.push(idx);
      }
    }
    return byCell;
  });
  const filled = new Uint8Array(target.length);
  const used = new Uint8Array(pieces.length);
  let found = 0;
  let nodes = 0;
  let aborted = false;
  const search = (from: number): void => {
    if (aborted || found >= limit) return;
    if (++nodes > maxNodes) {
      aborted = true;
      return;
    }
    let i = from;
    while (i < target.length && filled[i]) i++;
    if (i === target.length) {
      found += 1;
      return;
    }
    for (let p = 0; p < pieces.length; p++) {
      if (used[p]) continue;
      for (const idx of cover[p]![i]!) {
        if (idx.some((j) => filled[j])) continue;
        for (const j of idx) filled[j] = 1;
        used[p] = 1;
        search(i + 1);
        used[p] = 0;
        for (const j of idx) filled[j] = 0;
        if (aborted || found >= limit) return;
      }
    }
  };
  search(0);
  return aborted ? -1 : found;
}

interface Built {
  board: ShapeFitBoard;
  /** 기준에서 얼마나 먼가 (0이면 기준을 채운 판) */
  gap: number;
}

/** 판 하나 만들기 (rng를 이어 쓴다) */
function buildOnce(rng: Rng, cfg: ShapeFitConfig, kind: GridKind): Built {
  const g = GRIDS[kind];
  const frame = g.frame(kind === "tri" ? cfg.triSize : cfg.squareSize);
  let target: Cell[] | null = null;
  for (let i = 0; i < 32 && target === null; i++) target = growTarget(rng, g, frame, cfg.cells);
  let gap = 0;
  if (target === null) {
    // 기준(구멍 없음·오목한 곳)을 못 맞춘 모양이라도 판은 만든다. 다른 시도에서 기준을 채운 판이 나오면 그 판을 쓴다
    gap += 10_000;
    target = frame.slice(0, cfg.cells);
  }

  const count = rng.int(cfg.pieces[0], cfg.pieces[1]);
  let parts: Cell[][] = [];
  let partGap = Number.POSITIVE_INFINITY;
  for (let i = 0; i < 24 && partGap > 0; i++) {
    const p = partition(rng, g, target, count, cfg.pieceSize);
    if (p === null) continue;
    let pg = 0;
    const bars = p.filter((piece) => isBar(g, piece)).length;
    if (bars > 1) pg += 100 * (bars - 1);
    const shapes = new Set(p.map((piece) => canonicalKey(g, piece)));
    if (shapes.size < p.length) pg += 1_000 * (p.length - shapes.size);
    if (pg < partGap) {
      parts = p;
      partGap = pg;
    }
  }
  if (parts.length === 0) {
    // 한 번도 못 나눈 판: 목표 모양 전체를 조각 하나로 둔다. 다른 시도에서 기준을 채운 판이 나오면 쓰이지 않는다
    parts = [target.slice()];
    partGap = 10_000;
  }
  gap += partGap;

  // 처음 방향: 정답 방향과 다르게 돌려 둔다 (모든 방향이 같은 모양이면 아무 방향)
  const pieces: Cell[][] = [];
  const answer: Placement[] = [];
  for (const cells of parts) {
    const home = shapeKey(g, cells);
    const turns = rng.shuffle(Array.from({ length: g.rotations - 1 }, (_, i) => i + 1));
    const k = turns.find((t) => shapeKey(g, turn(g, cells, t)) !== home) ?? turns[0] ?? 0;
    const base = turn(g, cells, k);
    const r = (g.rotations - k) % g.rotations;
    let mx = Number.POSITIVE_INFINITY;
    let my = Number.POSITIVE_INFINITY;
    for (const c of cells) {
      const [x, y] = g.origin(c);
      mx = Math.min(mx, x);
      my = Math.min(my, y);
    }
    pieces.push(base);
    answer.push([r, mx, my]);
  }

  const solutions =
    partGap >= 10_000 ? -1 : countSolutions(g, target, pieces, cfg.maxSolutions + 1, cfg.maxNodes);
  if (solutions === -1) gap += 1_000;
  else gap += Math.max(0, solutions - cfg.maxSolutions);

  return {
    board: { grid: kind, target: [...target].sort(byCell), pieces, answer, solutions },
    gap,
  };
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다. 놓기 { p, r, x, y } 또는 빼기 { p, out: true } */
function parseMove(
  move: unknown,
  count: number,
  rotations: number,
): { p: number; pl: Placement | null } | null {
  if (typeof move !== "object" || move === null) return null;
  const m = move as Record<string, unknown>;
  const int = (v: unknown, lo: number, hi: number) =>
    Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  if (!int(m.p, 0, count - 1)) return null;
  const p = m.p as number;
  if (m.out === true) return { p, pl: null };
  if (!int(m.r, 0, rotations - 1) || !int(m.x, -64, 64) || !int(m.y, -64, 64)) return null;
  return { p, pl: [m.r as number, m.x as number, m.y as number] };
}

/**
 * rules.board의 본체. 판과 함께 몇 번 만들었는지(tries, 1이면 처음 판이 기준을 채움)와 기준을 채웠는지(ok)를 돌려준다.
 * 판 보기·측정(데모 /dev/shape-fit/boards, SPEC M5-94)이 다시 만든 비율을 잴 때 쓴다
 */
export function buildBoard(
  rng: Rng,
  cfg: ShapeFitConfig,
): { board: ShapeFitBoard; tries: number; ok: boolean } {
  // 칸 종류는 먼저 한 번 고른다: 다시 만들 때마다 고르면 기준을 맞추기 어려운 쪽(삼각형)이 덜 나온다
  const kind: GridKind = rng.int(0, 99) < cfg.triPct ? "tri" : "square";
  let best: Built | null = null;
  for (let i = 0; i < cfg.maxTries; i++) {
    const b = buildOnce(rng, cfg, kind);
    if (b.gap === 0) return { board: b.board, tries: i + 1, ok: true };
    if (best === null || b.gap < best.gap) best = b;
  }
  return { board: best!.board, tries: cfg.maxTries, ok: false };
}

export const rules = {
  config(difficulty: string): ShapeFitConfig {
    return CONFIGS[difficulty as ShapeFitDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 기준(구멍 없음, 오목한 곳, 조각 크기, 막대 1개 이하, 같은 모양 없음, 풀이 maxSolutions개 이하)을 채운 판이 나올 때까지
   * 같은 난수를 이어 써서 다시 만든다. maxTries번 안에 못 찾으면 기준에 가장 가까운 판 (같으면 먼저 나온 것)
   */
  board(rng: Rng, cfg: ShapeFitConfig): ShapeFitBoard {
    return buildBoard(rng, cfg).board;
  },

  start(board: ShapeFitBoard): ShapeFitPlay {
    return { at: board.pieces.map(() => null), doneAt: null };
  },

  /**
   * 조각 놓기·옮기기(이미 놓인 조각을 다시 놓으면 옮긴다)와 빼기. 목표 모양 밖·다른 조각과 겹침·다 채운 뒤·모양이 틀린 수는
   * play 그대로. 조각이 모두 놓이면(= 빈틈없이 다 찼다) doneAt = atMs
   */
  move(board: ShapeFitBoard, play: ShapeFitPlay, move: unknown, atMs: number): ShapeFitPlay {
    if (play.doneAt !== null) return play;
    const m = parseMove(move, board.pieces.length, gridOf(board).rotations);
    if (m === null) return play;
    if (m.pl === null) {
      if (play.at[m.p] === null) return play;
      const at = play.at.slice();
      at[m.p] = null;
      return { at, doneAt: null };
    }
    if (!fits(board, play, m.p, m.pl)) return play;
    const at = play.at.slice();
    at[m.p] = m.pl;
    // 조각 칸 수의 합이 목표 모양 칸 수와 같고 겹치지 않으므로, 모두 놓이면 다 찬 것이다
    return { at, doneAt: at.every((pl) => pl !== null) ? atMs : null };
  },

  /**
   * 채웠으면 value = 채운 시간을 1/100초로 내린 ms (화면에 같은 시간이면 같은 값, 공동 순위).
   * 못 채웠으면 탈락(공동 꼴찌, 0점). 결과 글은 게임 문구 noPlayLabel
   */
  result(_board: ShapeFitBoard, play: ShapeFitPlay): BoardResult {
    if (play.doneAt === null) return { value: 0, eliminated: true };
    return { value: Math.floor(play.doneAt / 10) * 10 };
  },

  /** 다 채웠으면 끝 (모두 끝나면 5초 뒤 라운드 종료, manifest.allDoneEndSec) */
  done(_board: ShapeFitBoard, play: ShapeFitPlay): boolean {
    return play.doneAt !== null;
  },
} satisfies BoardRules<ShapeFitConfig, ShapeFitBoard, ShapeFitPlay>;
