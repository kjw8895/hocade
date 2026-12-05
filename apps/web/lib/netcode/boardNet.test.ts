// M5-85: 판형 공유 판 연결 (ADR-48). 내 수는 보내는 순간 그려지고, 서버 판이 내 수를 반영해 와도 화면이 고쳐지지 않는다.
// 남의 수와 같은 칸이 겹칠 때만 서버 판으로 고쳐진다
import type { BoardRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createBoardNet, type BoardIn } from "./boardNet";

type Cells = number[];
/** 칸 수 = 경기 시작 인원 + 2. 수 = 칸 번호, 누르면 그 사람 자리 번호로 덮어쓴다 */
const rules: BoardRules<object, { size: number }, null, Cells> &
  Required<Pick<BoardRules<object, { size: number }, null, Cells>, "shared" | "share">> = {
  config: () => ({}),
  board: (_rng, _cfg, players) => ({ size: players + 2 }),
  start: () => null,
  move: (_b, play) => play,
  result: () => ({ value: 0 }),
  shared: (b) => Array.from({ length: b.size }, () => -1),
  share(b, cells, who, m) {
    const cell = (m as { cell?: unknown } | null)?.cell;
    if (typeof cell !== "number" || cell < 0 || cell >= b.size) return cells;
    const next = [...cells];
    next[cell] = who.index;
    return next;
  },
};

function setup() {
  const sent: { t: "answer"; round: number; q: number; a: unknown }[] = [];
  let now = 0;
  const board = createBoardNet({
    rules,
    me: { id: "g_me", index: 1 },
    round: 2,
    seed: 7,
    difficulty: "normal",
    playerCount: 3,
    send: (m) => sent.push(m),
    nowMs: () => now,
  });
  const frames: { drawn: unknown; confirmed: unknown }[] = [];
  board.net.onSnapshot((drawn, confirmed) => frames.push({ drawn, confirmed }));
  return { board, sent, frames, tick: (ms: number) => (now += ms) };
}

const msg = (s: Cells, ack: Record<string, number>, round = 2): BoardIn => ({ round, s, ack });

describe("createBoardNet", () => {
  it("처음 판은 시드·경기 시작 인원으로 만들고, 구독 즉시 넘긴다", () => {
    const { frames, board } = setup();
    expect(frames).toEqual([{ drawn: [-1, -1, -1, -1, -1], confirmed: [-1, -1, -1, -1, -1] }]);
    expect(board.peek()).toEqual({
      confirmed: [-1, -1, -1, -1, -1],
      drawn: [-1, -1, -1, -1, -1],
      pending: 0,
    });
  });

  it("내 수는 answer로 올리고 바로 그린다. 서버 판이 그 수를 반영해 오면 그린 판이 그대로다", () => {
    const { board, sent, frames, tick } = setup();
    tick(500);
    board.net.send({ q: 0, a: { cell: 0 } });
    board.net.send({ q: 1, a: { cell: 3 } });
    expect(sent).toEqual([
      { t: "answer", round: 2, q: 0, a: { cell: 0 } },
      { t: "answer", round: 2, q: 1, a: { cell: 3 } },
    ]);
    expect(frames.at(-1)!.drawn).toEqual([1, -1, -1, 1, -1]);
    expect(board.peek().pending).toBe(2);

    // 서버가 첫 수만 반영: 확인된 판 + 남은 내 수 = 그린 판이 바뀌지 않는다
    board.receive(msg([1, -1, -1, -1, -1], { g_me: 1 }));
    expect(frames.at(-1)).toEqual({ drawn: [1, -1, -1, 1, -1], confirmed: [1, -1, -1, -1, -1] });
    expect(board.peek().pending).toBe(1);
    board.receive(msg([1, -1, -1, 1, -1], { g_me: 2 }));
    expect(frames.at(-1)!.drawn).toEqual([1, -1, -1, 1, -1]);
    expect(board.peek().pending).toBe(0);
    // 내 수만 있는 동안 그린 판은 한 번도 다른 값이 된 적이 없다 (처음 판 → 첫 수 → 둘째 수)
    const distinct = new Set(frames.map((f) => JSON.stringify(f.drawn)));
    expect(distinct.size).toBe(3);
  });

  it("남이 같은 칸을 뒤에 누르면 서버 판으로 고쳐지고, 남의 칸은 그대로 받는다", () => {
    const { board, frames } = setup();
    board.net.send({ q: 0, a: { cell: 2 } });
    // 서버에 내 수 뒤에 g_other(자리 0)의 같은 칸 수가 들어왔다
    board.receive(msg([-1, -1, 0, -1, 0], { g_me: 1, g_other: 2 }));
    expect(frames.at(-1)!.drawn).toEqual([-1, -1, 0, -1, 0]);
  });

  it("ack 전인 내 수는 새 서버 판 위에 다시 겹친다 (남의 수가 먼저 와도 내 수가 위)", () => {
    const { board, frames } = setup();
    board.net.send({ q: 0, a: { cell: 2 } });
    board.receive(msg([-1, -1, 0, -1, -1], { g_other: 1 }));
    expect(frames.at(-1)).toEqual({ drawn: [-1, -1, 1, -1, -1], confirmed: [-1, -1, 0, -1, -1] });
  });

  it("다른 라운드 메시지, q 없는 수, dispose 뒤는 무시한다", () => {
    const { board, sent, frames } = setup();
    board.receive(msg([0, 0, 0, 0, 0], {}, 1));
    board.net.send({ a: { cell: 1 } });
    expect(frames).toHaveLength(1);
    expect(sent).toEqual([]);
    board.dispose();
    board.net.send({ q: 0, a: { cell: 1 } });
    board.receive(msg([0, 0, 0, 0, 0], {}));
    expect(sent).toEqual([]);
    expect(frames).toHaveLength(1);
  });

  it("내 수를 겹칠 때 share에 보낸 시각을 넘긴다", () => {
    const seen: number[] = [];
    const board = createBoardNet({
      rules: {
        ...rules,
        share: (b, s, who, m, atMs) => (seen.push(atMs), rules.share(b, s, who, m, atMs, {})),
      },
      me: { id: "g_me", index: 0 },
      round: 1,
      seed: 1,
      difficulty: "normal",
      playerCount: 1,
      send: () => {},
      nowMs: () => 1234,
    });
    board.net.send({ q: 0, a: { cell: 0 } });
    expect(seen).toEqual([1234]);
  });
});
