// 미로탈출 규칙 (docs/GAMES.md "미로탈출", SPEC Q79). 결정적 순수 함수: 난수는 world의 Rng만, 시간은 dtMs만 쓴다.
// Math.random·Date.now·crypto 금지, Phaser·DOM import 금지 (ARCHITECTURE §4).
//
// 사람마다 진행 (ARCHITECTURE §5.3b, ADR-31) + 공유 사건 (SPEC M5-50, ADR-36): 벽 부수기는 부순 사람의 step이 몸에
// broke(칸 번호)만 남기고, emit이 그것을 사건으로 내면 서버가 모두의 무대에 apply한다. step은 무대를 바꾸지 않는다.
//
// 좌표: 미로 칸 단위. **칸 가운데가 정수 좌표**이고 x는 오른쪽 +, y는 **아래쪽 +**다 (인내의 계단과 반대 — 화면·표준 입력과 같다).
// 칸 (x, y)는 x − 0.5 ~ x + 0.5를 차지한다. 미로 생성·충돌·모서리 보정·부수기는 무대 시안(M5-49)의 코드를 옮겼다.
import {
  rankByFinish,
  type LaneEntry,
  type LaneRules,
  type PlayerSlot,
  type RankEntry,
  type Rng,
  type StandardInput,
} from "@hocade/shared";
import { manifest } from "./manifest";

export interface MazeConfig {
  /** 미로 크기 (칸, 벽 포함). 홀수 */
  width: number;
  height: number;
  /** 최단 경로(시작 → 도착, 칸 이동 수)가 이보다 짧은 미로는 다시 만든다 (복잡도 기준) */
  minPath: number;
  /** 복잡도 기준을 채울 때까지 다시 만드는 최대 횟수. 넘으면 그때까지 가장 긴 미로 */
  maxTries: number;
  /** 이동 (칸/초) */
  speed: number;
  /** 몸 반지름 (칸) */
  radius: number;
  /** 부술 벽 면과 몸 가운데 사이가 이 안이어야 부순다 (칸) */
  breakReach: number;
  /** 사람마다 벽 부수기 횟수 */
  breaks: number;
}

export const DEFAULT_CONFIG = {
  width: 15,
  height: 23,
  minPath: 80,
  maxTries: 64,
  speed: 4.5,
  radius: 0.3,
  breakReach: 0.6,
  breaks: 1,
} as const satisfies MazeConfig;

// 난이도 없음 (보통·어려움 같음 — SPEC Q79)
export const CONFIGS = {
  normal: DEFAULT_CONFIG,
} as const satisfies Record<(typeof manifest.difficulties)[number], MazeConfig>;

export interface MazeWorld {
  width: number;
  height: number;
  /** 칸마다 1 = 벽, 0 = 길. 인덱스 = y × width + x. 부순 벽은 0이 된다 */
  cells: number[];
  /** 부순 벽 칸 (부순 순서대로). 씬이 잔해를 그린다 */
  broken: number[];
  start: { x: number; y: number };
  goal: { x: number; y: number };
  /** 아래 값은 config에서 옮겨 둔다 (step은 cfg를 받지 않는다 — §5.3b) */
  speed: number;
  radius: number;
  breakReach: number;
}

export interface MazeBody {
  /** 색 (PlayerSlot.index) */
  index: number;
  x: number;
  y: number;
  /** 마지막으로 움직인 방향 (상하좌우 하나, 처음은 위). 벽 부수기는 이 방향 바로 앞 칸 */
  fx: -1 | 0 | 1;
  fy: -1 | 0 | 1;
  /** 그림 좌우 (마지막 가로 이동이 왼쪽이면 -1) */
  facing: -1 | 1;
  moving: boolean;
  /** 남은 벽 부수기 */
  breaks: number;
  /** 지난 걸음에 action1을 누르고 있었는지. 부수기는 **누른 순간**에만 (누른 채 걸으면 닿는 벽마다 부서지지 않게) */
  held: boolean;
  /** 이 걸음에 부순 벽 칸. 다음 걸음에는 없어진다 (emit이 사건으로 낸다) */
  broke?: number;
}

export type MazeEvent = { cell: number };

const DIRS = [
  [2, 0],
  [-2, 0],
  [0, 2],
  [0, -2],
] as const;
const STEPS4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** 스택 백트래킹 완전 미로 (두 칸 사이 길이 하나). 방은 홀수 좌표, 시작 (1, height − 2) */
export function generateCells(width: number, height: number, rng: Rng): number[] {
  const cells = new Array<number>(width * height).fill(1);
  const at = (x: number, y: number) => y * width + x;
  const stack: [number, number][] = [[1, height - 2]];
  cells[at(1, height - 2)] = 0;
  while (stack.length > 0) {
    const [x, y] = stack[stack.length - 1]!;
    const open = DIRS.filter(([dx, dy]) => {
      const nx = x + dx;
      const ny = y + dy;
      return nx > 0 && ny > 0 && nx < width - 1 && ny < height - 1 && cells[at(nx, ny)] === 1;
    });
    if (open.length === 0) {
      stack.pop();
      continue;
    }
    const [dx, dy] = open[rng.int(0, open.length - 1)]!;
    cells[at(x + dx / 2, y + dy / 2)] = 0;
    cells[at(x + dx, y + dy)] = 0;
    stack.push([x + dx, y + dy]);
  }
  return cells;
}

/** 최단 경로의 칸 이동 수 (BFS). 닿을 수 없으면 -1 */
export function shortestPath(
  world: Pick<MazeWorld, "width" | "height" | "cells" | "start" | "goal">,
): number {
  const { width, height, cells, start, goal } = world;
  const dist = new Array<number>(width * height).fill(-1);
  const from = start.y * width + start.x;
  const to = goal.y * width + goal.x;
  dist[from] = 0;
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const c = queue[i]!;
    if (c === to) return dist[c]!;
    const x = c % width;
    const y = (c - x) / width;
    for (const [dx, dy] of STEPS4) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const k = ny * width + nx;
      if (cells[k] === 0 && dist[k] === -1) {
        dist[k] = dist[c]! + 1;
        queue.push(k);
      }
    }
  }
  return -1;
}

const isWall = (w: MazeWorld, x: number, y: number) =>
  x < 0 || y < 0 || x >= w.width || y >= w.height || w.cells[y * w.width + x] === 1;

/** 몸(원)이 벽 칸(사각형)과 겹치는가 */
function collides(w: MazeWorld, px: number, py: number): boolean {
  const r = w.radius;
  const x0 = Math.floor(px - r + 0.5);
  const x1 = Math.floor(px + r + 0.5);
  const y0 = Math.floor(py - r + 0.5);
  const y1 = Math.floor(py + r + 0.5);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isWall(w, x, y)) continue;
      const cx = Math.max(x - 0.5, Math.min(px, x + 0.5));
      const cy = Math.max(y - 0.5, Math.min(py, y + 0.5));
      if ((px - cx) ** 2 + (py - cy) ** 2 < r * r - 1e-9) return true;
    }
  }
  return false;
}

/** 클라이언트가 보낸 이동 값은 믿지 않는다: 유한한 숫자가 아니면 0 */
function axis(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * 대각선으로 보는 기울기: 작은 쪽 성분이 큰 쪽의 tan 22.5°배 이상 (8방향 경계). 이보다 덜 기울이면 큰 쪽 하나로만 간다 (SPEC Q108)
 */
const DIAGONAL = Math.tan(Math.PI / 8);

const isDiagonal = (dx: number, dy: number) =>
  dx !== 0 &&
  dy !== 0 &&
  Math.min(Math.abs(dx), Math.abs(dy)) >= Math.max(Math.abs(dx), Math.abs(dy)) * DIAGONAL;

/**
 * 대각선 하위 걸음 하나 (SPEC M5-80). 민 방향 그대로 비스듬히 가고, 한 축이 막히면 열린 축으로 제 속도로 미끄러진다
 * (큰 쪽 축부터, 봄버맨처럼). 위로 가다 11시로 밀면 왼쪽 벽을 따라 올라가다가, 왼쪽 길이 열리는 모서리를 비스듬히 돌아 들어간다.
 * 두 축이 다 막혀 모서리에 걸리면 가려는 쪽 칸이 열린 통로의 가운데로 당긴다 (모서리 보정, 큰 쪽 축부터)
 */
function slide(w: MazeWorld, b: { x: number; y: number }, ux: number, uy: number, d: number) {
  const go = (nx: number, ny: number) => {
    if (collides(w, nx, ny)) return false;
    b.x = nx;
    b.y = ny;
    return true;
  };
  if (go(b.x + ux * d, b.y + uy * d)) return;
  const horizFirst = Math.abs(ux) >= Math.abs(uy);
  const axes: [number, number][] = horizFirst
    ? [
        [Math.sign(ux), 0],
        [0, Math.sign(uy)],
      ]
    : [
        [0, Math.sign(uy)],
        [Math.sign(ux), 0],
      ];
  for (const [ax, ay] of axes) if (go(b.x + ax * d, b.y + ay * d)) return;
  for (const [ax, ay] of axes) {
    const col = Math.round(b.x);
    const row = Math.round(b.y);
    if (isWall(w, col + ax, row + ay)) continue;
    if (
      ax !== 0 &&
      b.y !== row &&
      go(b.x, b.y + Math.sign(row - b.y) * Math.min(d, Math.abs(row - b.y)))
    )
      return;
    if (
      ay !== 0 &&
      b.x !== col &&
      go(b.x + Math.sign(col - b.x) * Math.min(d, Math.abs(col - b.x)), b.y)
    )
      return;
  }
}

/** 한 하위 걸음 이동 거리 상한 (칸). 몸 반지름보다 충분히 작아 벽을 뚫고 지나가지 않는다 */
const SUB_STEP = 0.05;

const TICK_MS = 1000 / (manifest.tickRate ?? 20);

export const rules = {
  config(difficulty: string): MazeConfig {
    return CONFIGS[difficulty as keyof typeof CONFIGS] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 같은 시드 → 같은 미로. 최단 경로가 minPath보다 짧으면 **같은 rng를 이어 써서** 다시 만든다 (결정적).
   * maxTries번 안에 못 채우면 그때까지 가장 긴 미로 (15×23·80칸이면 약 42%가 채워서 사실상 일어나지 않는다)
   */
  world(rng: Rng, cfg: MazeConfig): MazeWorld {
    const start = { x: 1, y: cfg.height - 2 };
    const goal = { x: cfg.width - 2, y: 1 };
    let best: { cells: number[]; len: number } | undefined;
    for (let i = 0; i < cfg.maxTries; i++) {
      const cells = generateCells(cfg.width, cfg.height, rng);
      const len = shortestPath({ width: cfg.width, height: cfg.height, cells, start, goal });
      if (!best || len > best.len) best = { cells, len };
      if (len >= cfg.minPath) break;
    }
    return {
      width: cfg.width,
      height: cfg.height,
      cells: best!.cells,
      broken: [],
      start,
      goal,
      speed: cfg.speed,
      radius: cfg.radius,
      breakReach: cfg.breakReach,
    };
  },

  /** 모두 시작 칸 가운데 같은 자리 (캐릭터끼리 겹쳐도 서로 통과한다) */
  start(world: MazeWorld, slot: PlayerSlot, cfg: MazeConfig): MazeBody {
    return {
      index: slot.index,
      x: world.start.x,
      y: world.start.y,
      fx: 0,
      fy: -1,
      facing: 1,
      moving: false,
      breaks: cfg.breaks,
      held: false,
    };
  },

  step(world: MazeWorld, body: MazeBody, input, dtMs: number): MazeBody {
    const i = (input ?? undefined) as StandardInput | undefined;
    const m = typeof i === "object" && i !== null ? i.move : undefined;
    const dx = axis(typeof m === "object" && m !== null ? m.x : undefined);
    const dy = axis(typeof m === "object" && m !== null ? m.y : undefined);
    const press = typeof i === "object" && i !== null && i.action1 === true;
    const b: MazeBody = {
      index: body.index,
      x: body.x,
      y: body.y,
      fx: body.fx,
      fy: body.fy,
      facing: body.facing,
      moving: false,
      breaks: body.breaks,
      held: press,
    };

    if (dx !== 0 || dy !== 0) {
      b.moving = true;
      const dist = (world.speed * Math.max(0, dtMs)) / 1000;
      const subs = Math.max(1, Math.ceil(dist / SUB_STEP));
      const d = dist / subs;
      if (isDiagonal(dx, dy)) {
        const len = Math.hypot(dx, dy);
        const [x0, y0] = [b.x, b.y];
        for (let k = 0; k < subs; k++) slide(world, b, dx / len, dy / len, d);
        // 바라보는 방향(벽 부수기)은 상하좌우 하나: 이번 걸음에 더 많이 움직인 축 (같으면 가로). 못 움직였으면 그대로
        const mx = b.x - x0;
        const my = b.y - y0;
        if (mx !== 0 || my !== 0) {
          const horiz = Math.abs(mx) >= Math.abs(my);
          b.fx = (horiz ? Math.sign(mx) : 0) as -1 | 0 | 1;
          b.fy = (horiz ? 0 : Math.sign(my)) as -1 | 0 | 1;
        }
        b.facing = Math.sign(dx) as -1 | 1;
      } else {
        // 대각선이 아니면 방향 4개 중 하나: 더 많이 민 쪽 (같으면 가로). 모서리 보정은 주축 기준
        const horiz = Math.abs(dx) >= Math.abs(dy);
        const ix = horiz ? Math.sign(dx) : 0;
        const iy = horiz ? 0 : Math.sign(dy);
        b.fx = ix as -1 | 0 | 1;
        b.fy = iy as -1 | 0 | 1;
        if (ix !== 0) b.facing = ix as -1 | 1;
        for (let k = 0; k < subs; k++) {
          if (ix !== 0) {
            const nx = b.x + ix * d;
            if (!collides(world, nx, b.y)) b.x = nx;
            // 모서리 보정: 가려는 쪽 칸이 열려 있으면 통로 가운데로 당긴다 (조이스틱으로도 좁은 통로에 쉽게 들어간다)
            const row = Math.round(b.y);
            const ahead = Math.round(b.x) + ix;
            if (b.y !== row && !isWall(world, ahead, row) && Math.abs(b.y - row) < 0.5) {
              const ny = b.y + Math.sign(row - b.y) * Math.min(d, Math.abs(row - b.y));
              if (!collides(world, b.x, ny)) b.y = ny;
            }
          } else {
            const ny = b.y + iy * d;
            if (!collides(world, b.x, ny)) b.y = ny;
            const col = Math.round(b.x);
            const ahead = Math.round(b.y) + iy;
            if (b.x !== col && !isWall(world, col, ahead) && Math.abs(b.x - col) < 0.5) {
              const nx = b.x + Math.sign(col - b.x) * Math.min(d, Math.abs(col - b.x));
              if (!collides(world, nx, b.y)) b.x = nx;
            }
          }
        }
      }
    }

    // 벽 부수기: 누른 순간, 바라보는 방향 바로 앞 칸이 안쪽 벽이고 0.6칸 안이면. 이 걸음에는 아직 벽이 있다
    if (press && !body.held && b.breaks > 0) {
      const cell = breakTarget(world, b);
      if (cell !== undefined) {
        b.breaks -= 1;
        b.broke = cell;
      }
    }
    return b;
  },

  /** 몸 가운데가 도착 칸 안 */
  finished(world: MazeWorld, body: MazeBody): boolean {
    return Math.round(body.x) === world.goal.x && Math.round(body.y) === world.goal.y;
  },

  /** 도착 순. 같은 걸음이면 공동, 못 도착한 사람은 공동 꼴찌 (0점) */
  ranking(entries: readonly LaneEntry<MazeBody>[]): RankEntry[] {
    return rankByFinish(entries, TICK_MS);
  },

  encode(body: MazeBody): object {
    return body;
  },

  /** 스냅샷은 네트워크에서 온 값이라 모양을 확인한다 */
  decode(data: unknown): MazeBody {
    const b = data as MazeBody;
    const dir = (v: unknown) => v === -1 || v === 0 || v === 1;
    if (
      typeof b?.index !== "number" ||
      typeof b.x !== "number" ||
      typeof b.y !== "number" ||
      !dir(b.fx) ||
      !dir(b.fy) ||
      (b.facing !== -1 && b.facing !== 1) ||
      typeof b.moving !== "boolean" ||
      typeof b.breaks !== "number" ||
      typeof b.held !== "boolean" ||
      (b.broke !== undefined && typeof b.broke !== "number")
    ) {
      throw new Error("maze: 잘못된 스냅샷");
    }
    const out: MazeBody = {
      index: b.index,
      x: b.x,
      y: b.y,
      fx: b.fx,
      fy: b.fy,
      facing: b.facing,
      moving: b.moving,
      breaks: b.breaks,
      held: b.held,
    };
    if (b.broke !== undefined) out.broke = b.broke;
    return out;
  },

  /** 이 걸음에 벽을 부쉈으면 그 칸 (SPEC M5-50) */
  emit(_world: MazeWorld, _before: MazeBody, after: MazeBody): MazeEvent | undefined {
    return after.broke === undefined ? undefined : { cell: after.broke };
  },

  /**
   * 벽 칸을 길로 바꾼 새 무대. 서버를 거쳐 온 사건이라도 모양을 믿지 않는다: 안쪽 벽 칸이 아니면(바깥 테두리, 이미 길,
   * 범위 밖, 숫자가 아님) 무대를 그대로 돌려준다
   */
  apply(world: MazeWorld, event: unknown): MazeWorld {
    const cell = (event as { cell?: unknown } | null)?.cell;
    if (typeof cell !== "number" || !Number.isInteger(cell)) return world;
    const x = cell % world.width;
    const y = (cell - x) / world.width;
    if (!isInner(world, x, y) || world.cells[cell] !== 1) return world;
    const cells = world.cells.slice();
    cells[cell] = 0;
    return { ...world, cells, broken: [...world.broken, cell] };
  },
} satisfies LaneRules<MazeConfig, MazeWorld, MazeBody, unknown>;

/** 바깥 테두리를 뺀 안쪽 칸인가 */
function isInner(w: MazeWorld, x: number, y: number): boolean {
  return x > 0 && y > 0 && x < w.width - 1 && y < w.height - 1;
}

/** 지금 몸에서 부술 수 있는 벽 칸 (없으면 undefined). 씬이 "부술 수 있음" 표시에 쓴다 */
export function breakTarget(world: MazeWorld, b: MazeBody): number | undefined {
  if (b.fx === 0 && b.fy === 0) return undefined;
  const tx = Math.round(b.x) + b.fx;
  const ty = Math.round(b.y) + b.fy;
  if (!isInner(world, tx, ty) || !isWall(world, tx, ty)) return undefined;
  // 벽의 마주 보는 면과 몸 가운데 사이
  const face = b.fx !== 0 ? Math.abs(tx - b.fx * 0.5 - b.x) : Math.abs(ty - b.fy * 0.5 - b.y);
  if (face > world.breakReach) return undefined;
  return ty * world.width + tx;
}
