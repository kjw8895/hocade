// 땅따먹기 규칙 (docs/GAMES.md). 판형 + 공유 판 (ARCHITECTURE §5.2b·§7.2, ADR-48):
// 판 하나를 모두 같이 칠한다. 칸을 누르면 빈 칸이든 상대 칸이든 내 색이 되고, 끝났을 때 내 칸이 많은 순.
// 칸 주인은 각자의 play가 아니라 공유 판(shared)에 있다. 서버가 받은 순서대로 share로 반영하므로
// 같은 칸을 거의 동시에 누르면 서버에 늦게 도착한 수가 주인이다 (SPEC Q119).
// 결정적 순수 함수: 난수·시간을 쓰지 않는다. Phaser·DOM import 금지.
import type { BoardResult, BoardRules, PlayerId, PlayerSlot, Rng } from "@hocade/shared";

/** 난이도가 없어 설정할 값이 없다 */
export type TileGrabConfig = Record<string, never>;

export interface TileGrabBoard {
  /** 한 변의 칸 수 (판은 size × size) */
  size: number;
}

/** 각자 상태는 쓰지 않는다 (칸 주인은 공유 판에 있다) */
export type TileGrabPlay = null;

/** 빈 칸 */
export const EMPTY = -1;

export interface TileGrabShared {
  /** 칸마다 주인의 자리 번호(PlayerSlot.index), 빈 칸은 -1. 왼쪽 위부터 줄 순서 */
  cells: number[];
  /** 자리 번호 → 참가자 id. 채점에서 사람마다 칸을 세고, 나간 사람 칸도 판에 남긴다 */
  seats: Record<string, PlayerId>;
}

/** 경기 시작 인원으로 판 크기: 1~4명 6×6, 5~8명 7×7, 9~12명 8×8 (SPEC Q119) */
export function boardSize(playerCount: number): number {
  if (playerCount <= 4) return 6;
  if (playerCount <= 8) return 7;
  return 8;
}

/** 클라이언트가 보낸 수는 모양을 믿지 않는다. 판 안의 칸 번호가 아니면 null */
function parseCell(move: unknown, size: number): number | null {
  const cell = (move as { cell?: unknown } | null)?.cell;
  if (typeof cell !== "number" || !Number.isInteger(cell)) return null;
  return cell >= 0 && cell < size * size ? cell : null;
}

/** 이 사람(id)의 칸 수 */
export function cellsOf(shared: TileGrabShared, id: PlayerId): number {
  let n = 0;
  for (const owner of shared.cells) if (owner !== EMPTY && shared.seats[owner] === id) n += 1;
  return n;
}

export const rules = {
  config(): TileGrabConfig {
    return {};
  },

  board(_rng: Rng, _cfg: TileGrabConfig, playerCount: number): TileGrabBoard {
    return { size: boardSize(playerCount) };
  },

  start(): TileGrabPlay {
    return null;
  },

  /** 칸 주인은 share가 바꾼다. play는 쓰지 않는다 */
  move(_board: TileGrabBoard, play: TileGrabPlay): TileGrabPlay {
    return play;
  },

  /** settle이 있어 쓰이지 않는다 (계약상 둔다) */
  result(): BoardResult {
    return { value: 0 };
  },

  shared(board: TileGrabBoard): TileGrabShared {
    return { cells: Array.from({ length: board.size * board.size }, () => EMPTY), seats: {} };
  },

  /** 판 안의 칸이면 내 색으로. 이미 내 칸이거나 판 밖이면 그대로 */
  share(
    board: TileGrabBoard,
    shared: TileGrabShared,
    who: PlayerSlot,
    move: unknown,
  ): TileGrabShared {
    const cell = parseCell(move, board.size);
    if (cell === null || shared.cells[cell] === who.index) return shared;
    const cells = [...shared.cells];
    cells[cell] = who.index;
    const seats =
      shared.seats[who.index] === who.id ? shared.seats : { ...shared.seats, [who.index]: who.id };
    return { cells, seats };
  },

  /** 끝났을 때 판에서 사람마다 칸 수. 같은 칸 수면 공동 순위 (manifest tieBreak: shared) */
  settle(
    board: TileGrabBoard,
    plays: Readonly<Record<PlayerId, TileGrabPlay>>,
    _cfg: TileGrabConfig,
    _endMs: number,
    shared?: TileGrabShared,
  ): Record<PlayerId, BoardResult> {
    const final = shared ?? rules.shared(board);
    return Object.fromEntries(Object.keys(plays).map((id) => [id, { value: cellsOf(final, id) }]));
  },
} satisfies BoardRules<TileGrabConfig, TileGrabBoard, TileGrabPlay, TileGrabShared>;
