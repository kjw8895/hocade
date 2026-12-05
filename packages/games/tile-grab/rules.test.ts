// 땅따먹기 규칙 (docs/GAMES.md, SPEC M5-86)
import { boardEntries, createRng, rankByValue, roundScores } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { EMPTY, boardSize, cellsOf, rules, type TileGrabShared } from "./rules";

const cfg = rules.config();
const rng = () => createRng(1);
const A = { id: "a", index: 0 };
const B = { id: "b", index: 1 };
const C = { id: "c", index: 2 };

/** 수열을 공유 판에 차례로 반영한다 */
function play(players: number, moves: [typeof A, unknown][]): TileGrabShared {
  const board = rules.board(rng(), cfg, players);
  let s = rules.shared(board);
  for (const [who, m] of moves) s = rules.share(board, s, who, m);
  return s;
}

/** 서버 boardRound.end와 같은 길로 순위·점수를 낸다 */
function rank(players: number, ids: string[], s: TileGrabShared) {
  const board = rules.board(rng(), cfg, players);
  const plays = Object.fromEntries(ids.map((id) => [id, rules.start()]));
  const entries = boardEntries(rules, board, ids, plays, cfg, manifest.durationSec * 1000, s);
  return rankByValue(entries, manifest.scoring.order, manifest.scoring.tieBreak);
}

describe("tile-grab 계약", () => {
  it("판형 계약 테스트를 통과한다 (공유 판 훅 포함)", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (b, r) => ({ cell: r.int(-2, b.size * b.size + 1) }),
      }),
    ).toEqual([]);
  });
});

describe("tile-grab 판", () => {
  it("판 크기는 경기 시작 인원으로: 1~4명 6×6, 5~8명 7×7, 9~12명 8×8", () => {
    expect([1, 2, 4, 5, 8, 9, 12].map(boardSize)).toEqual([6, 6, 6, 7, 7, 8, 8]);
    expect(rules.board(rng(), cfg, 4)).toEqual({ size: 6 });
    expect(rules.board(rng(), cfg, 5)).toEqual({ size: 7 });
    expect(rules.board(rng(), cfg, 8)).toEqual({ size: 7 });
    expect(rules.board(rng(), cfg, 9)).toEqual({ size: 8 });
  });

  it("처음 판은 모두 빈 칸", () => {
    for (const n of [1, 2, 12]) {
      const board = rules.board(rng(), cfg, n);
      expect(rules.shared(board)).toEqual({
        cells: Array.from({ length: board.size ** 2 }, () => EMPTY),
        seats: {},
      });
    }
  });
});

describe("tile-grab 칸 칠하기", () => {
  it("빈 칸을 누르면 내 색, 상대 칸도 한 번에 내 색이 된다", () => {
    const s1 = play(2, [[A, { cell: 0 }]]);
    expect(s1.cells[0]).toBe(0);
    expect(s1.seats).toEqual({ 0: "a" });
    const s2 = play(2, [
      [A, { cell: 0 }],
      [B, { cell: 0 }],
    ]);
    expect(s2.cells[0]).toBe(1);
    expect(s2.seats).toEqual({ 0: "a", 1: "b" });
  });

  it("이미 내 칸이면 판이 그대로다 (같은 객체)", () => {
    const board = rules.board(rng(), cfg, 2);
    const s = rules.share(board, rules.shared(board), A, { cell: 3 });
    expect(rules.share(board, s, A, { cell: 3 })).toBe(s);
  });

  it("판 밖·모양이 틀린 수는 판이 그대로다", () => {
    const board = rules.board(rng(), cfg, 2); // 6×6 = 36칸
    const s = rules.shared(board);
    for (const bad of [null, {}, { cell: -1 }, { cell: 36 }, { cell: 1.5 }, { cell: "3" }, 5]) {
      expect(rules.share(board, s, A, bad)).toBe(s);
    }
    expect(rules.share(board, s, A, { cell: 35 }).cells[35]).toBe(0);
  });

  it("같은 칸을 여럿이 누르면 마지막(서버에 늦게 도착한) 수가 주인", () => {
    const s = play(3, [
      [A, { cell: 5 }],
      [C, { cell: 5 }],
      [B, { cell: 5 }],
    ]);
    expect(s.cells[5]).toBe(1);
    expect(cellsOf(s, "b")).toBe(1);
    expect(cellsOf(s, "a")).toBe(0);
  });
});

describe("tile-grab 채점", () => {
  it("끝났을 때 내 칸이 많은 순", () => {
    const s = play(3, [
      [A, { cell: 0 }],
      [A, { cell: 1 }],
      [B, { cell: 2 }],
      [C, { cell: 3 }],
      [C, { cell: 4 }],
      [C, { cell: 5 }],
    ]);
    expect(rank(3, ["a", "b", "c"], s)).toEqual([
      { playerId: "c", rank: 1, value: 3 },
      { playerId: "a", rank: 2, value: 2 },
      { playerId: "b", rank: 3, value: 1 },
    ]);
  });

  it("같은 칸 수면 공동 순위 (먼저 칠한 시각으로 가르지 않는다)", () => {
    const s = play(3, [
      [A, { cell: 0 }],
      [B, { cell: 1 }],
      [C, { cell: 2 }],
      [C, { cell: 3 }],
    ]);
    const ranking = rank(3, ["a", "b", "c"], s);
    expect(ranking.map((r) => [r.playerId, r.rank, r.value])).toEqual([
      ["c", 1, 2],
      ["a", 2, 1],
      ["b", 2, 1],
    ]);
    const scores = roundScores(ranking);
    expect(scores.a).toBe(scores.b);
  });

  it("하나도 못 칠하면 0칸이고, 모두 0칸이면 모두 공동 1위", () => {
    const empty = play(2, []);
    expect(rank(2, ["a", "b"], empty).map((r) => [r.rank, r.value])).toEqual([
      [1, 0],
      [1, 0],
    ]);
  });

  it("빠진 사람 칸은 판에 남고, 다른 사람이 가져갈 수 있다", () => {
    // b가 칠한 뒤 나가서 마지막 채점 참가자에 없다
    const s = play(3, [
      [B, { cell: 0 }],
      [B, { cell: 1 }],
      [A, { cell: 1 }],
    ]);
    expect(s.cells.slice(0, 2)).toEqual([1, 0]);
    expect(rank(3, ["a", "c"], s)).toEqual([
      { playerId: "a", rank: 1, value: 1 },
      { playerId: "c", rank: 2, value: 0 },
    ]);
  });

  it("1명이 되어도 그대로 채점한다 (경기 중 이탈, SPEC Q19)", () => {
    const s = play(2, [
      [A, { cell: 0 }],
      [A, { cell: 7 }],
    ]);
    expect(rank(2, ["a"], s)).toEqual([{ playerId: "a", rank: 1, value: 2 }]);
  });

  it("12명이면 8×8 판을 자리 번호 0~11로 나눠 칠한다", () => {
    const players = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, index: i }));
    const moves = Array.from(
      { length: 64 },
      (_, cell) => [players[cell % 12]!, { cell }] as [typeof A, unknown],
    );
    const s = play(12, moves);
    expect(s.cells).toHaveLength(64);
    const ranking = rank(
      12,
      players.map((p) => p.id),
      s,
    );
    // 64 = 12 × 5 + 4: p0~p3이 6칸 공동 1위, 나머지 5칸 공동 5위
    expect(ranking.filter((r) => r.rank === 1).map((r) => [r.playerId, r.value])).toEqual([
      ["p0", 6],
      ["p1", 6],
      ["p2", 6],
      ["p3", 6],
    ]);
    expect(ranking.filter((r) => r.rank === 5)).toHaveLength(8);
  });

  it("공유 판이 없으면(복구 실패) 모두 0칸", () => {
    const board = rules.board(rng(), cfg, 2);
    expect(rules.settle(board, { a: null, b: null }, cfg, 0)).toEqual({
      a: { value: 0 },
      b: { value: 0 },
    });
  });
});
