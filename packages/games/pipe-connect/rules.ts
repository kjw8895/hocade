// 파이프 연결 규칙 (docs/GAMES.md "파이프 연결", SPEC Q125·Q126). 판형 (ARCHITECTURE §5.2b).
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
// 판 생성은 정수 연산만 쓴다: 다시 뽑는 횟수(= rng 소비)가 서버·브라우저에서 같아야 한다 (ADR-20).
//
// 칸 번호 = 줄 × n + 열. 판 왼쪽 밖 시작 관은 startRow 줄 0열의 왼쪽, 오른쪽 밖 끝 관은 endRow 줄 마지막 열의 오른쪽.
// 타일은 구멍 비트로 나타낸다: 위 1, 오른쪽 2, 아래 4, 왼쪽 8. 직선 5(위·아래), 꺾임 3(위·오른쪽), 세 갈래 7(위·오른쪽·아래).
// 한 번 누르면 시계 방향으로 90도 돈다(비트를 한 칸씩 민다). 타일 종류는 바뀌지 않는다.
//
// 풀 수 없는 판은 나오지 않는다: 정답 길을 먼저 놓고 타일을 돌리기만 하므로 길 위 칸을 되돌리면 늘 이어진다.
import type { BoardResult, BoardRules, Rng } from "@hocade/shared";
import { manifest, type PipeConnectDifficulty } from "./manifest";

export interface PipeConnectConfig {
  /** 판 한 변의 칸 수 */
  n: number;
  /** 정답 길이 이보다 짧은 판은 다시 만든다 (칸) */
  minLen: number;
  /** 길이 아닌 칸이 세 갈래일 확률 (백분율, 정수). 나머지는 직선·꺾임 반반 */
  teePct: number;
  /** 정답 길을 맞추는 데 드는 탭 수가 이보다 적은 판은 다시 만든다 */
  minTaps: number;
  /** 다시 만드는 최대 횟수. 넘으면 그중 기준에 가장 가까운 판 */
  maxTries: number;
}

// 임시값 (SPEC Q126, M5-91 측정 뒤 확정)
export const CONFIGS = {
  normal: { n: 5, minLen: 8, teePct: 25, minTaps: 8, maxTries: 64 },
  hard: { n: 6, minLen: 12, teePct: 40, minTaps: 14, maxTries: 64 },
} as const satisfies Record<PipeConnectDifficulty, PipeConnectConfig>;

/** 구멍 비트 */
export const UP = 1;
export const RIGHT = 2;
export const DOWN = 4;
export const LEFT = 8;
export const STRAIGHT = UP | DOWN;
export const CORNER = UP | RIGHT;
export const TEE = UP | RIGHT | DOWN;

/** 방향 비트, 줄·열 변화, 맞은편 비트 */
export const SIDES: readonly { bit: number; dr: number; dc: number; opp: number }[] = [
  { bit: UP, dr: -1, dc: 0, opp: DOWN },
  { bit: RIGHT, dr: 0, dc: 1, opp: LEFT },
  { bit: DOWN, dr: 1, dc: 0, opp: UP },
  { bit: LEFT, dr: 0, dc: -1, opp: RIGHT },
];

export interface PipeConnectBoard {
  n: number;
  /** 시작 관이 붙은 줄 (0열 왼쪽) */
  startRow: number;
  /** 끝 관이 붙은 줄 (마지막 열 오른쪽) */
  endRow: number;
  /** 처음 타일 (구멍 비트). 끝 칸은 오른쪽이 막혀 있다 */
  cells: number[];
  /** 정답 길 칸 순서 (시작 칸 → 끝 칸) */
  path: number[];
  /** 정답 길 칸의 맞는 방향 (길이 아닌 칸은 0) */
  answer: number[];
  /** 정답 길을 맞추는 최소 탭 수 (생성 기준 확인·측정용, SPEC M5-91) */
  taps: number;
}

export interface PipeConnectPlay {
  /** 지금 타일 */
  cells: number[];
  /** 이은 시각(라운드 시작 기준 ms). 못 이었으면 null */
  doneAt: number | null;
}

/** 시계 방향 90도 */
export function rotate(mask: number): number {
  return ((mask << 1) | (mask >> 3)) & 15;
}

/** from을 몇 번 돌리면 to가 되나 (안 되면 -1). 직선은 두 번이면 제자리라 최소 횟수다 */
export function tapsTo(from: number, to: number): number {
  let m = from;
  for (let i = 0; i < 4; i++) {
    if (m === to) return i;
    m = rotate(m);
  }
  return -1;
}

/** 시작 관에서 물이 닿는 칸 (시작 칸이 왼쪽으로 열려 있어야 들어온다) */
export function flow(board: Pick<PipeConnectBoard, "n" | "startRow">, cells: readonly number[]) {
  const { n } = board;
  const wet = new Array<boolean>(n * n).fill(false);
  const s = board.startRow * n;
  if (!((cells[s] ?? 0) & LEFT)) return wet;
  const queue = [s];
  wet[s] = true;
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head]!;
    const r = Math.floor(k / n);
    const c = k % n;
    for (const { bit, dr, dc, opp } of SIDES) {
      if (!(cells[k]! & bit)) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= n || nc < 0 || nc >= n) continue;
      const nk = nr * n + nc;
      if (wet[nk] || !(cells[nk]! & opp)) continue;
      wet[nk] = true;
      queue.push(nk);
    }
  }
  return wet;
}

/** 물이 끝 칸에 닿고 끝 칸이 끝 관 쪽(오른쪽)으로 열려 있으면 이은 것 */
export function connected(
  board: Pick<PipeConnectBoard, "n" | "startRow" | "endRow">,
  cells: readonly number[],
): boolean {
  const end = board.endRow * board.n + board.n - 1;
  return flow(board, cells)[end] === true && (cells[end]! & RIGHT) !== 0;
}

/** 정답 길대로 누를 칸 순서 (테스트·E2E·데모 해답). 다른 길로 먼저 이어지면 뒤는 남는다 */
export function solution(
  board: PipeConnectBoard,
  cells: readonly number[] = board.cells,
): number[] {
  const out: number[] = [];
  for (const k of board.path) {
    const t = tapsTo(cells[k]!, board.answer[k]!);
    for (let i = 0; i < t; i++) out.push(k);
  }
  return out;
}

/**
 * 시작 칸에서 끝 칸까지 무작위 깊이 우선 탐색으로 길 하나. 끝에 minLen보다 짧게 닿으면 그 도착만 무르고 계속 찾는다.
 * 그래도 못 찾으면 길이 조건 없이 다시 찾는다 (판은 이어진 격자라 늘 찾는다)
 */
function findPath(rng: Rng, n: number, start: number, end: number, minLen: number): number[] {
  const walk = (min: number): number[] | null => {
    const seen = new Set<number>();
    const path: number[] = [];
    const dfs = (k: number): boolean => {
      seen.add(k);
      path.push(k);
      if (k === end) {
        if (path.length >= min) return true;
        path.pop();
        seen.delete(k);
        return false;
      }
      const r = Math.floor(k / n);
      const c = k % n;
      for (const { dr, dc } of rng.shuffle(SIDES)) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= n || nc < 0 || nc >= n || seen.has(nr * n + nc)) continue;
        if (dfs(nr * n + nc)) return true;
      }
      path.pop();
      return false;
    };
    return dfs(start) ? path : null;
  };
  return walk(minLen) ?? walk(1)!;
}

/** 판 하나 만들기 (rng를 이어 쓴다) */
function buildOnce(rng: Rng, cfg: PipeConnectConfig): PipeConnectBoard {
  const { n } = cfg;
  const startRow = rng.int(0, n - 1);
  const endRow = rng.int(0, n - 1);
  const start = startRow * n;
  const end = endRow * n + n - 1;
  const path = findPath(rng, n, start, end, cfg.minLen);
  const answer = new Array<number>(n * n).fill(0);
  path.forEach((k, i) => {
    for (const other of [path[i - 1], path[i + 1]]) {
      if (other === undefined) continue;
      const dr = Math.floor(other / n) - Math.floor(k / n);
      const dc = (other % n) - (k % n);
      answer[k]! |= SIDES.find((s) => s.dr === dr && s.dc === dc)!.bit;
    }
  });
  answer[start]! |= LEFT;
  answer[end]! |= RIGHT;
  const onPath = new Set(path);
  const cells = answer.map((a, k) => {
    let m = onPath.has(k)
      ? a
      : rng.int(0, 99) < cfg.teePct
        ? TEE
        : rng.int(0, 1) === 0
          ? STRAIGHT
          : CORNER;
    for (let t = rng.int(0, 3); t > 0; t--) m = rotate(m);
    return m;
  });
  // 끝 칸은 끝 관 쪽을 막는다: 끝 칸을 한 번도 돌리지 않고 이어지는 판은 없다
  while (cells[end]! & RIGHT) cells[end] = rotate(cells[end]!);
  let taps = 0;
  for (const k of path) taps += tapsTo(cells[k]!, answer[k]!);
  return { n, startRow, endRow, cells, path, answer, taps };
}

/** 기준에서 얼마나 먼가 (0이면 기준을 채운 판) */
function gap(b: PipeConnectBoard, cfg: PipeConnectConfig): number {
  // 끝 칸이 막혀 있어 처음부터 이어진 판은 나오지 않지만, 문서 규칙대로 그런 판은 쓰지 않는다
  if (connected(b, b.cells)) return Number.MAX_SAFE_INTEGER;
  return Math.max(cfg.minLen - b.path.length, 0) + Math.max(cfg.minTaps - b.taps, 0);
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다 */
function parseMove(move: unknown, n: number): number | null {
  const cell = (move as { cell?: unknown } | null)?.cell;
  return Number.isInteger(cell) && (cell as number) >= 0 && (cell as number) < n * n
    ? (cell as number)
    : null;
}

export const rules = {
  config(difficulty: string): PipeConnectConfig {
    return CONFIGS[difficulty as PipeConnectDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 정답 길이 minLen 이상이고 최소 탭 수가 minTaps 이상인 판이 나올 때까지 같은 난수를 이어 써서 다시 만든다.
   * maxTries번 안에 못 찾으면 기준에 가장 가까운 판 (같으면 먼저 나온 것)
   */
  board(rng: Rng, cfg: PipeConnectConfig): PipeConnectBoard {
    let best: PipeConnectBoard | null = null;
    let bestGap = Number.POSITIVE_INFINITY;
    for (let i = 0; i < cfg.maxTries; i++) {
      const b = buildOnce(rng, cfg);
      const g = gap(b, cfg);
      if (g === 0) return b;
      if (g < bestGap) {
        best = b;
        bestGap = g;
      }
    }
    return best!;
  },

  start(board: PipeConnectBoard): PipeConnectPlay {
    return { cells: [...board.cells], doneAt: null };
  },

  /** 누른 칸을 시계 방향으로 90도. 이은 뒤·모양이 틀린 수는 play 그대로. 이으면 doneAt = atMs */
  move(
    board: PipeConnectBoard,
    play: PipeConnectPlay,
    move: unknown,
    atMs: number,
  ): PipeConnectPlay {
    if (play.doneAt !== null) return play;
    const cell = parseMove(move, board.n);
    if (cell === null) return play;
    const cells = [...play.cells];
    cells[cell] = rotate(cells[cell]!);
    return { cells, doneAt: connected(board, cells) ? atMs : null };
  },

  /**
   * 이었으면 value = 이은 시간을 1/100초로 내린 ms (화면에 같은 시간이면 같은 값, 공동 순위).
   * 못 이었으면 탈락(공동 꼴찌, 0점). 결과 글은 게임 문구 noPlayLabel
   */
  result(_board: PipeConnectBoard, play: PipeConnectPlay): BoardResult {
    if (play.doneAt === null) return { value: 0, eliminated: true };
    return { value: Math.floor(play.doneAt / 10) * 10 };
  },

  /** 이었으면 끝 (모두 끝나면 5초 뒤 라운드 종료, manifest.allDoneEndSec) */
  done(_board: PipeConnectBoard, play: PipeConnectPlay): boolean {
    return play.doneAt !== null;
  },
} satisfies BoardRules<PipeConnectConfig, PipeConnectBoard, PipeConnectPlay>;
