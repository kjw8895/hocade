// 블록 굴리기 규칙 (docs/GAMES.md "블록 굴리기", SPEC Q104). 판형 (ARCHITECTURE §5.2b).
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
// 판 생성은 정수 연산만 쓴다: 다시 뽑는 횟수(= rng 소비)가 서버·브라우저에서 같아야 한다 (ADR-20).
//
// 좌표: 칸 (x, y), x는 오른쪽 +, **y는 화면 안쪽(위 키) +**. 칸 번호 = y × w + x.
// 블록 자세 o: "S" 세움(1칸), "X" 가로로 누움((x,y)~(x+1,y)), "Y" 세로로 누움((x,y)~(x,y+1)).
// 수는 방향 하나("up"·"down"·"left"·"right")이고 한 수 = 90도 한 번 구르기다.
import type { BoardResult, Rng } from "@hocade/shared";
import { manifest, type BlockRollDifficulty } from "./manifest";

export interface BlockRollConfig {
  /** 무대 크기 (칸) */
  w: number;
  h: number;
  /** 시작에서 무작위로 굴리는 횟수. 밟은 칸이 타일이 된다 */
  walk: number;
  /** 이웃 타일이 2개 이상인 빈칸을 메울 확률 (백분율, 정수) */
  fillPct: number;
  /** 구멍까지 최단 해가 이보다 짧은 무대는 다시 만든다 */
  minMoves: number;
  /** 구멍까지 최단 해가 이보다 긴 무대는 다시 만든다. 상한이 없으면 Infinity */
  maxMoves: number;
  /** 다시 만드는 최대 횟수. 넘으면 그중 최단 해가 [minMoves, maxMoves]에 가장 가까운 무대 */
  maxTries: number;
}

// 보통 9×5·최단 8~12수 (2026-12-02 변경, 처음 10×6·10수 이상), 어려움 12×7·최단 13~18수 (SPEC Q104·M5-72·M10-47-6)
export const CONFIGS = {
  normal: { w: 9, h: 5, walk: 20, fillPct: 45, minMoves: 8, maxMoves: 12, maxTries: 64 },
  hard: { w: 12, h: 7, walk: 34, fillPct: 45, minMoves: 13, maxMoves: 18, maxTries: 64 },
  // 15×9·굴리기 48번·최단 20~35수 (SPEC Q131·M10-47-6. 처음 18수 이상, 그다음 24수 이상·다시 만들기 256번이었다가
  // 시안을 풀어 보고 20~35수로 정했다). 20수 이상은 판 3개 중 1개꼴이라 다시 만들기 64번이면 충분하다
  "very-hard": {
    w: 15,
    h: 9,
    walk: 48,
    fillPct: 45,
    minMoves: 20,
    maxMoves: 35,
    maxTries: 64,
  },
} as const satisfies Record<BlockRollDifficulty, BlockRollConfig>;

export type Dir = "up" | "down" | "left" | "right";
export const DIRS: readonly Dir[] = ["up", "down", "left", "right"];
export type Pose = "S" | "X" | "Y";

export interface Block {
  x: number;
  y: number;
  o: Pose;
}

export interface BlockRollBoard {
  w: number;
  h: number;
  /** 타일이 있는 칸 번호 (오름차순). 구멍 칸도 타일로 친다 (눕혀서 걸치면 지나간다) */
  tiles: number[];
  /** 시작 칸 (세운 자세로 놓인다) */
  start: { x: number; y: number };
  /** 구멍 칸. 세운 자세로 올라서면 도착 */
  goal: { x: number; y: number };
  /** 시작에서 구멍까지 최단 수 (생성 기준 확인·테스트용) */
  minMoves: number;
}

export interface BlockRollPlay {
  x: number;
  y: number;
  o: Pose;
  /** 떨어진 횟수 */
  falls: number;
  /** 구멍에 들어간 시각(라운드 시작 기준 ms). 못 들어갔으면 null */
  doneAt: number | null;
}

/** 한 번 구른 자리 (판과 상관없이 자세만으로 정해진다) */
export function roll(b: Block, d: Dir): Block {
  const { x, y, o } = b;
  if (o === "S") {
    if (d === "right") return { x: x + 1, y, o: "X" };
    if (d === "left") return { x: x - 2, y, o: "X" };
    if (d === "up") return { x, y: y + 1, o: "Y" };
    return { x, y: y - 2, o: "Y" };
  }
  if (o === "X") {
    if (d === "right") return { x: x + 2, y, o: "S" };
    if (d === "left") return { x: x - 1, y, o: "S" };
    if (d === "up") return { x, y: y + 1, o: "X" };
    return { x, y: y - 1, o: "X" };
  }
  if (d === "up") return { x, y: y + 2, o: "S" };
  if (d === "down") return { x, y: y - 1, o: "S" };
  if (d === "right") return { x: x + 1, y, o: "Y" };
  return { x: x - 1, y, o: "Y" };
}

/** 블록이 차지한 칸 */
export function cellsOf(b: Block): [number, number][] {
  if (b.o === "S") return [[b.x, b.y]];
  if (b.o === "X")
    return [
      [b.x, b.y],
      [b.x + 1, b.y],
    ];
  return [
    [b.x, b.y],
    [b.x, b.y + 1],
  ];
}

/** 블록이 놓인 칸이 모두 타일인가 (아니면 떨어진다) */
export function supported(
  board: Pick<BlockRollBoard, "w" | "h">,
  tiles: ReadonlySet<number>,
  b: Block,
): boolean {
  return cellsOf(b).every(
    ([x, y]) => x >= 0 && y >= 0 && x < board.w && y < board.h && tiles.has(y * board.w + x),
  );
}

const keyOf = (b: Block) => `${b.x},${b.y},${b.o}`;
const isGoal = (board: BlockRollBoard, b: Block) =>
  b.o === "S" && b.x === board.goal.x && b.y === board.goal.y;

/**
 * 시작에서 각 자세까지 최단 수 (BFS). 떨어지는 수는 쓰지 않는다.
 * 구멍에 세워 들어가면 끝이지만, 생성에서는 구멍을 정하기 전에 부르므로 끝을 따지지 않는다
 */
function distances(
  board: Pick<BlockRollBoard, "w" | "h">,
  tiles: ReadonlySet<number>,
  start: Block,
) {
  const dist = new Map<string, { b: Block; d: number }>([[keyOf(start), { b: start, d: 0 }]]);
  const queue: Block[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const d = dist.get(keyOf(cur))!.d;
    for (const dir of DIRS) {
      const next = roll(cur, dir);
      if (!supported(board, tiles, next) || dist.has(keyOf(next))) continue;
      dist.set(keyOf(next), { b: next, d: d + 1 });
      queue.push(next);
    }
  }
  return dist;
}

/** 시작(또는 from)에서 구멍까지 최단 수열. 갈 수 없으면 null (테스트·E2E·데모 해답) */
export function solve(board: BlockRollBoard, from?: Block): Dir[] | null {
  const tiles = new Set(board.tiles);
  const start: Block = from ?? { ...board.start, o: "S" };
  const prev = new Map<string, { k: string; d: Dir } | null>([[keyOf(start), null]]);
  const queue: Block[] = [start];
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    if (isGoal(board, cur)) {
      const path: Dir[] = [];
      let k = keyOf(cur);
      for (let p = prev.get(k); p; p = prev.get(k)) {
        path.unshift(p.d);
        k = p.k;
      }
      return path;
    }
    for (const dir of DIRS) {
      const next = roll(cur, dir);
      if (!supported(board, tiles, next) || prev.has(keyOf(next))) continue;
      prev.set(keyOf(next), { k: keyOf(cur), d: dir });
      queue.push(next);
    }
  }
  return null;
}

/** 무대 하나 만들기 (rng를 이어 쓴다). 구멍은 세워서 갈 수 있는 칸 중 최단 수가 가장 긴 칸 */
function buildOnce(rng: Rng, cfg: BlockRollConfig): BlockRollBoard {
  const { w, h } = cfg;
  const tiles = new Set<number>();
  const inside = (b: Block) => cellsOf(b).every(([x, y]) => x >= 0 && y >= 0 && x < w && y < h);
  const mark = (b: Block) => cellsOf(b).forEach(([x, y]) => tiles.add(y * w + x));
  const start: Block = { x: 1, y: rng.int(0, h - 1), o: "S" };
  let cur = start;
  mark(cur);
  // 오른쪽으로 치우친 무작위 굴리기. 무대 밖으로 나가는 방향이면 8번까지 다시 고른다
  const bias: readonly Dir[] = ["right", "right", "up", "down", "left"];
  for (let i = 0; i < cfg.walk; i++) {
    for (let k = 0; k < 8; k++) {
      const next = roll(cur, rng.pick(bias));
      if (inside(next)) {
        cur = next;
        break;
      }
    }
    mark(cur);
  }
  // 이웃 타일이 2개 이상인 빈칸 일부를 메운다 (모양이 길쭉한 길만 되지 않게)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (tiles.has(y * w + x)) continue;
      let n = 0;
      if (x > 0 && tiles.has(y * w + x - 1)) n++;
      if (x < w - 1 && tiles.has(y * w + x + 1)) n++;
      if (y > 0 && tiles.has((y - 1) * w + x)) n++;
      if (y < h - 1 && tiles.has((y + 1) * w + x)) n++;
      if (n >= 2 && rng.int(0, 99) < cfg.fillPct) tiles.add(y * w + x);
    }
  }
  // 구멍: 세운 자세 중 가장 먼 칸. 같은 거리면 BFS에서 먼저 닿은 칸 (결정적)
  let goal = { x: start.x, y: start.y };
  let best = 0;
  for (const { b, d } of distances({ w, h }, tiles, start).values()) {
    if (b.o === "S" && d > best) {
      best = d;
      goal = { x: b.x, y: b.y };
    }
  }
  return {
    w,
    h,
    tiles: [...tiles].sort((a, b) => a - b),
    start: { x: start.x, y: start.y },
    goal,
    minMoves: best,
  };
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다 */
function parseMove(move: unknown): Dir | null {
  return typeof move === "string" && (DIRS as readonly string[]).includes(move)
    ? (move as Dir)
    : null;
}

/** 판마다 타일 집합을 한 번만 만든다 (move가 수마다 불린다) */
const tileSets = new WeakMap<BlockRollBoard, ReadonlySet<number>>();
function tileSet(board: BlockRollBoard): ReadonlySet<number> {
  let set = tileSets.get(board);
  if (!set) {
    set = new Set(board.tiles);
    tileSets.set(board, set);
  }
  return set;
}

export const rules = {
  config(difficulty: string): BlockRollConfig {
    return CONFIGS[difficulty as BlockRollDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 최단 해가 [minMoves, maxMoves] 안인 무대가 나올 때까지 같은 난수를 이어 써서 다시 만든다.
   * maxTries번 안에 못 찾으면 범위에서 가장 가까운 무대 (같으면 먼저 나온 것).
   * 상한이 Infinity면 "가장 긴 무대"를 고르는 것과 같다
   */
  board(rng: Rng, cfg: BlockRollConfig): BlockRollBoard {
    const gap = (m: number) => Math.max(cfg.minMoves - m, m - cfg.maxMoves, 0);
    let best: BlockRollBoard | null = null;
    for (let i = 0; i < cfg.maxTries; i++) {
      const b = buildOnce(rng, cfg);
      if (gap(b.minMoves) === 0) return b;
      if (best === null || gap(b.minMoves) < gap(best.minMoves)) best = b;
    }
    return best!;
  },

  start(board: BlockRollBoard): BlockRollPlay {
    return { x: board.start.x, y: board.start.y, o: "S", falls: 0, doneAt: null };
  },

  /**
   * 한 번 구르기. 도착 뒤·모양이 틀린 수는 play 그대로.
   * 구른 뒤 한 칸이라도 타일이 아니면 떨어진다: 시작 칸·세운 자세로 돌아가고 낙하 +1.
   * 세운 자세로 구멍 칸에 서면 도착 (doneAt = atMs)
   */
  move(board: BlockRollBoard, play: BlockRollPlay, move: unknown, atMs: number): BlockRollPlay {
    if (play.doneAt !== null) return play;
    const dir = parseMove(move);
    if (dir === null) return play;
    const next = roll(play, dir);
    if (!supported(board, tileSet(board), next)) {
      return { x: board.start.x, y: board.start.y, o: "S", falls: play.falls + 1, doneAt: null };
    }
    return { ...next, falls: play.falls, doneAt: isGoal(board, next) ? atMs : null };
  },

  /**
   * 도착: value = 도착 시간을 1/100초로 내린 ms(화면에 같은 시간이면 같은 값), atMs = **낙하 횟수**.
   * atMs는 tieBreak earliest의 둘째 기준으로만 쓰인다: 같은 시간이면 낙하가 적은 쪽이 위 (ARCHITECTURE §5.2b).
   * 못 넣었으면 탈락(공동 꼴찌, 0점). 결과 글은 게임 문구 noPlayLabel
   */
  result(_board: BlockRollBoard, play: BlockRollPlay): BoardResult {
    if (play.doneAt === null) return { value: 0, eliminated: true };
    return { value: Math.floor(play.doneAt / 10) * 10, atMs: play.falls };
  },

  /** 구멍에 들어갔으면 끝 (모두 끝나면 5초 뒤 라운드 종료, manifest.allDoneEndSec) */
  done(_board: BlockRollBoard, play: BlockRollPlay): boolean {
    return play.doneAt !== null;
  },
};
