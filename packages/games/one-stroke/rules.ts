// 한붓그리기 규칙 (docs/GAMES.md "한붓그리기", SPEC Q133·Q134). 판형 (ARCHITECTURE §5.2b).
// 결정적 순수 함수: 난수는 넘겨받은 Rng만, 시간은 넘겨받은 atMs만 쓴다. Phaser·DOM import 금지.
// 판 생성은 정수 연산만 쓴다: 다시 뽑는 횟수(= rng 소비)가 서버·브라우저에서 같아야 한다 (ADR-20).
//
// 칸 번호 = 줄 × n + 열. 줄은 상하좌우로 맞닿은 칸만 잇는다.
// 판은 한 줄을 먼저 긋고 지나지 않은 칸을 막아 만든다. 그래서 풀 수 없는 판은 나오지 않는다 (만든 줄이 정답).
// 매우 어려움은 만든 줄의 마지막 칸을 끝 칸으로 정한다 (SPEC Q133, M5-99). 보통·어려움은 끝이 자유다.
// 그리는 중인 줄은 씬만 갖고, 서버에는 완성한 줄 전체를 한 번 보낸다 (Q133). 서버는 move에서 줄을 검사한다.
import type { BoardResult, BoardRules, Dir, Rng } from "@hocade/shared";
import { manifest, type OneStrokeDifficulty } from "./manifest";

export interface OneStrokeConfig {
  /** 판 한 변의 칸 수 */
  n: number;
  /** 막힌 칸 수 범위 (양 끝 포함) */
  minBlocked: number;
  maxBlocked: number;
  /** 함정 지수(%)가 이보다 큰 판은 다시 만든다 */
  maxTrap: number;
  /** 함정 지수를 재는 풀이 횟수 */
  trials: number;
  /** 줄을 그을 때 흔들기: 다음 칸 점수 = 남은 이웃 수 × 4 + 0 ~ jitter−1 정수 난수 */
  jitter: number;
  /** 다시 만드는 최대 횟수. 넘으면 그중 기준에 가장 가까운 판 */
  maxTries: number;
  /** 끝 칸도 정한다 (만든 줄의 마지막 칸). 끝 칸은 다른 칸을 다 지난 뒤에만 들어갈 수 있다 */
  fixedEnd: boolean;
}

// SPEC Q134. 흔들기 12는 "남은 이웃 수 + 0~3 사이 난수"와 같다. 보통·어려움은 임시값(M5-97 판 보기 뒤 확정).
// 매우 어려움은 8×8·막힌 칸 8~13개·끝 칸 고정·함정 지수 5 이하 (2026-12-12 사용자 결정, M5-99: 7×7·끝 자유는
// 너무 쉬웠다). 끝 칸이 있으면 함정 지수도 끝 칸에서 끝나야 성공으로 센다.
// 다시 만들기는 보통·어려움 128번, 매우 어려움 512번이다 (2026-12-11 사용자 결정): 64번이면 시드 300개 중
// 보통·어려움 3판씩이 기준을 못 채운다. 512번으로도 판 하나 만드는 데 최대 25ms 안쪽 (PC Node)
// 매우 어려움은 오늘의 도전 전용, 방에서는 고를 수 없다 (SPEC Q130)
export const CONFIGS = {
  normal: {
    n: 5,
    minBlocked: 3,
    maxBlocked: 6,
    maxTrap: 90,
    trials: 100,
    jitter: 12,
    maxTries: 128,
    fixedEnd: false,
  },
  hard: {
    n: 6,
    minBlocked: 4,
    maxBlocked: 8,
    maxTrap: 60,
    trials: 100,
    jitter: 12,
    maxTries: 128,
    fixedEnd: false,
  },
  "very-hard": {
    n: 8,
    minBlocked: 8,
    maxBlocked: 13,
    maxTrap: 5,
    trials: 100,
    jitter: 12,
    maxTries: 512,
    fixedEnd: true,
  },
} as const satisfies Record<OneStrokeDifficulty, OneStrokeConfig>;

export interface OneStrokeBoard {
  n: number;
  /** 시작 칸 */
  start: number;
  /** 끝 칸. null이면 끝은 자유 (보통·어려움) */
  end: number | null;
  /** 막힌 칸 (작은 번호부터) */
  blocked: number[];
  /** 만든 줄 = 정답 하나 (시작 칸부터). 정답은 이것 말고도 있을 수 있다 */
  path: number[];
  /** 함정 지수 (%, 생성 기준 확인·측정용, SPEC M5-97) */
  trap: number;
  /** 다시 만든 횟수 (측정용). 0이면 처음 만든 판 */
  retries: number;
}

export interface OneStrokePlay {
  /** 받은 줄 (완성한 줄). 완성 전이면 빈 배열 */
  path: number[];
  /** 완성한 시각(라운드 시작 기준 ms). 못 했으면 null */
  doneAt: number | null;
}

/** 상하좌우 이웃 (위·아래·왼쪽·오른쪽 순서. 생성이 이 순서에 기대므로 바꾸면 판이 달라진다) */
export function neighbors(n: number, k: number): number[] {
  const r = Math.floor(k / n);
  const c = k % n;
  const out: number[] = [];
  if (r > 0) out.push(k - n);
  if (r < n - 1) out.push(k + n);
  if (c > 0) out.push(k - 1);
  if (c < n - 1) out.push(k + 1);
  return out;
}

/** 두 칸이 상하좌우로 맞닿았나 */
export function adjacent(n: number, a: number, b: number): boolean {
  const dr = Math.abs(Math.floor(a / n) - Math.floor(b / n));
  const dc = Math.abs((a % n) - (b % n));
  return dr + dc === 1;
}

/** 지나야 하는 칸 수 (막힌 칸을 뺀 칸) */
export function openCount(board: Pick<OneStrokeBoard, "n" | "blocked">): number {
  return board.n * board.n - board.blocked.length;
}

/**
 * 한 줄 긋기: 무작위 칸에서 시작해 아직 안 지난 이웃 중 "남은 이웃 수 × 4 + 흔들기"가 가장 작은 칸으로 간다
 * (같으면 neighbors 순서상 먼저). 더 갈 곳이 없으면 멈춘다
 */
function walk(rng: Rng, n: number, jitter: number): number[] {
  const seen = new Array<boolean>(n * n).fill(false);
  let cur = rng.int(0, n * n - 1);
  seen[cur] = true;
  const path = [cur];
  for (;;) {
    let best = -1;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const c of neighbors(n, cur)) {
      if (seen[c]) continue;
      let free = 0;
      for (const d of neighbors(n, c)) if (!seen[d]) free++;
      const score = free * 4 + rng.int(0, jitter - 1);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (best < 0) return path;
    seen[best] = true;
    path.push(best);
    cur = best;
  }
}

/**
 * 함정 지수 (%): 시작 칸에서 "남은 이웃이 가장 적은 칸부터, 같으면 무작위"로 긋는 풀이를 trials번 해서 끝까지 간 비율.
 * 끝 칸이 있는 판은 끝 칸에 마지막에만 들어가고, 끝 칸에서 끝나야 성공이다.
 * 직관대로 그었을 때 막히기 쉬운 판일수록 낮다. rng를 이어 쓰므로 같은 시드면 같은 값이다
 */
export function trapIndex(
  rng: Rng,
  board: Pick<OneStrokeBoard, "n" | "start" | "end" | "blocked">,
  trials: number,
): number {
  const { n } = board;
  const total = openCount(board);
  let ok = 0;
  for (let t = 0; t < trials; t++) {
    const seen = new Array<boolean>(n * n).fill(false);
    for (const b of board.blocked) seen[b] = true;
    let cur = board.start;
    seen[cur] = true;
    let len = 1;
    for (;;) {
      let fewest = Number.POSITIVE_INFINITY;
      let picks: number[] = [];
      for (const c of neighbors(n, cur)) {
        if (seen[c]) continue;
        // 끝 칸은 마지막에만 들어간다
        if (c === board.end && len < total - 1) continue;
        let free = 0;
        for (const d of neighbors(n, c)) if (!seen[d]) free++;
        if (free < fewest) {
          fewest = free;
          picks = [c];
        } else if (free === fewest) picks.push(c);
      }
      if (picks.length === 0) break;
      cur = picks.length === 1 ? picks[0]! : picks[rng.int(0, picks.length - 1)]!;
      seen[cur] = true;
      len++;
    }
    if (len === total && (board.end === null || cur === board.end)) ok++;
  }
  return Math.round((ok * 100) / trials);
}

/** 판 하나 만들기 (rng를 이어 쓴다). 막힌 칸 수가 범위 밖이면 함정 지수는 재지 않는다(-1) */
function buildOnce(rng: Rng, cfg: OneStrokeConfig): Omit<OneStrokeBoard, "retries"> {
  const { n } = cfg;
  const path = walk(rng, n, cfg.jitter);
  const onPath = new Array<boolean>(n * n).fill(false);
  for (const k of path) onPath[k] = true;
  const blocked: number[] = [];
  for (let k = 0; k < n * n; k++) if (!onPath[k]) blocked.push(k);
  const base = {
    n,
    start: path[0]!,
    end: cfg.fixedEnd ? path[path.length - 1]! : null,
    blocked,
    path,
  };
  const inRange = blocked.length >= cfg.minBlocked && blocked.length <= cfg.maxBlocked;
  return { ...base, trap: inRange ? trapIndex(rng, base, cfg.trials) : -1 };
}

/** 기준에서 얼마나 먼가 (0이면 기준을 채운 판). 막힌 칸 수 차이를 먼저 본다 */
function gap(b: Omit<OneStrokeBoard, "retries">, cfg: OneStrokeConfig): number {
  const count = b.blocked.length;
  const blockedGap = Math.max(cfg.minBlocked - count, 0) + Math.max(count - cfg.maxBlocked, 0);
  if (blockedGap > 0) return 1000 + blockedGap;
  return Math.max(b.trap - cfg.maxTrap, 0);
}

/**
 * 맞는 완성 줄인가: 시작 칸에서 시작해, 막힌 칸을 뺀 모든 칸을 한 번씩, 맞닿은 칸으로만 잇는다.
 * 끝 칸이 있는 판은 끝 칸에서 끝나야 한다.
 * 클라이언트가 보낸 값이라 모양을 믿지 않는다
 */
export function isComplete(board: OneStrokeBoard, path: unknown): path is number[] {
  if (!Array.isArray(path) || path.length !== openCount(board)) return false;
  const { n } = board;
  const closed = new Array<boolean>(n * n).fill(false);
  for (const b of board.blocked) closed[b] = true;
  for (let i = 0; i < path.length; i++) {
    const k: unknown = path[i];
    if (!Number.isInteger(k) || (k as number) < 0 || (k as number) >= n * n) return false;
    if (closed[k as number]) return false;
    if (i === 0 ? k !== board.start : !adjacent(n, path[i - 1] as number, k as number)) {
      return false;
    }
    if (i === path.length - 1 && board.end !== null && k !== board.end) return false;
    closed[k as number] = true;
  }
  return true;
}

// ── 그리는 중인 줄 (씬 전용, 서버는 쓰지 않는다) ─────────────

/** 이 칸으로 줄을 한 칸 이을 수 있나: 줄 끝과 맞닿고, 막히지 않고, 아직 안 지난 칸. 끝 칸은 마지막 한 칸일 때만 */
function canExtend(board: OneStrokeBoard, path: readonly number[], cell: number): boolean {
  const n = board.n;
  if (!Number.isInteger(cell) || cell < 0 || cell >= n * n) return false;
  // 끝 칸은 다른 칸을 다 지난 뒤에만 (끝 칸이 있는 판)
  if (cell === board.end && path.length < openCount(board) - 1) return false;
  return (
    adjacent(n, path[path.length - 1]!, cell) &&
    !board.blocked.includes(cell) &&
    !path.includes(cell)
  );
}

/**
 * 칸을 눌렀을 때: 지나온 칸이면 거기까지 되돌리고, 줄 끝의 옆 빈칸이면 한 칸 잇고, 아니면 그대로.
 * 받은 배열을 바꾸지 않고, 바뀌지 않으면 같은 배열을 돌려준다
 */
export function tapCell(board: OneStrokeBoard, path: readonly number[], cell: number): number[] {
  const i = path.indexOf(cell);
  if (i >= 0) return i === path.length - 1 ? (path as number[]) : path.slice(0, i + 1);
  return canExtend(board, path, cell) ? [...path, cell] : (path as number[]);
}

/** 끌다가 칸에 닿았을 때: 바로 앞 칸이면 한 칸 되돌리고, 줄 끝의 옆 빈칸이면 한 칸 잇고, 아니면 그대로 */
export function dragCell(board: OneStrokeBoard, path: readonly number[], cell: number): number[] {
  if (path.length >= 2 && cell === path[path.length - 2]) return path.slice(0, -1);
  return canExtend(board, path, cell) ? [...path, cell] : (path as number[]);
}

const STEP: Record<Dir, { dr: number; dc: number }> = {
  up: { dr: -1, dc: 0 },
  down: { dr: 1, dc: 0 },
  left: { dr: 0, dc: -1 },
  right: { dr: 0, dc: 1 },
};

/** 방향키 한 번: 그 쪽 칸으로 dragCell (바로 앞 칸 쪽이면 되돌림). 판 밖이면 그대로 */
export function stepDir(board: OneStrokeBoard, path: readonly number[], dir: Dir): number[] {
  const { n } = board;
  const last = path[path.length - 1]!;
  const r = Math.floor(last / n) + STEP[dir].dr;
  const c = (last % n) + STEP[dir].dc;
  if (r < 0 || r >= n || c < 0 || c >= n) return path as number[];
  return dragCell(board, path, r * n + c);
}

export const rules = {
  config(difficulty: string): OneStrokeConfig {
    return CONFIGS[difficulty as OneStrokeDifficulty] ?? CONFIGS[manifest.defaultDifficulty];
  },

  /**
   * 막힌 칸 수가 범위 안이고 함정 지수가 maxTrap 이하인 판이 나올 때까지 같은 난수를 이어 써서 다시 만든다.
   * maxTries번 안에 못 찾으면 기준에 가장 가까운 판 (같으면 먼저 나온 것). 인원과 상관없다
   */
  board(rng: Rng, cfg: OneStrokeConfig): OneStrokeBoard {
    let best: Omit<OneStrokeBoard, "retries"> | null = null;
    let bestGap = Number.POSITIVE_INFINITY;
    let bestTry = 0;
    for (let i = 0; i < cfg.maxTries; i++) {
      const b = buildOnce(rng, cfg);
      const g = gap(b, cfg);
      if (g === 0) return { ...b, retries: i };
      if (g < bestGap) {
        best = b;
        bestGap = g;
        bestTry = i;
      }
    }
    return { ...best!, retries: bestTry };
  },

  start(): OneStrokePlay {
    return { path: [], doneAt: null };
  },

  /** 수 = { path: 완성한 줄 }. 맞는 줄이면 완성(doneAt = atMs). 완성 뒤·모양이 틀린 수는 play 그대로 */
  move(board: OneStrokeBoard, play: OneStrokePlay, move: unknown, atMs: number): OneStrokePlay {
    if (play.doneAt !== null) return play;
    const path = (move as { path?: unknown } | null)?.path;
    if (!isComplete(board, path)) return play;
    return { path: [...path], doneAt: atMs };
  },

  /**
   * 완성했으면 value = 완성 시간을 1/100초로 내린 ms (화면에 같은 시간이면 같은 값, 공동 순위).
   * 못 했으면 탈락(공동 꼴찌, 0점). 결과 글은 게임 문구 noPlayLabel
   */
  result(_board: OneStrokeBoard, play: OneStrokePlay): BoardResult {
    if (play.doneAt === null) return { value: 0, eliminated: true };
    return { value: Math.floor(play.doneAt / 10) * 10 };
  },

  /** 완성했으면 끝 (모두 끝나면 5초 뒤 라운드 종료, manifest.allDoneEndSec) */
  done(_board: OneStrokeBoard, play: OneStrokePlay): boolean {
    return play.doneAt !== null;
  },
} satisfies BoardRules<OneStrokeConfig, OneStrokeBoard, OneStrokePlay>;
