import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { canonicalKey, type Cell, isBar, key, shapeKey, square, turn } from "./grid";
import { manifest } from "./manifest";
import {
  buildBoard,
  CONFIGS,
  countSolutions,
  gridOf,
  pieceCells,
  rules,
  type ShapeFitBoard,
  type ShapeFitConfig,
  solution,
} from "./rules";

const boards = (cfg: ShapeFitConfig, count: number, from = 1) =>
  Array.from({ length: count }, (_, i) => rules.board(createRng(from + i), cfg));

/** 정답대로 놓아 본다 */
function solve(board: ShapeFitBoard, atMs = 1_000) {
  let p = rules.start(board);
  for (const m of solution(board)) p = rules.move(board, p, m, atMs);
  return p;
}

describe("도형 맞추기 계약", () => {
  it("판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (b, rng) =>
          rng.int(0, 4) === 0
            ? { p: rng.int(0, b.pieces.length - 1), out: true }
            : {
                p: rng.int(0, b.pieces.length - 1),
                r: rng.int(0, gridOf(b).rotations - 1),
                x: rng.int(-2, 6),
                y: rng.int(-2, 6),
              },
        moves: 60,
      }),
    ).toEqual([]);
  });
});

describe("도형 맞추기 판", () => {
  it("같은 시드면 같은 판", () => {
    for (const cfg of Object.values(CONFIGS)) {
      expect(rules.board(createRng(7), cfg)).toEqual(rules.board(createRng(7), cfg));
    }
  });

  it("모든 난이도(매우 어려움 포함)에서 사각형·삼각형 칸이 나온다", () => {
    for (const cfg of Object.values(CONFIGS)) {
      const kinds = new Set(boards(cfg, 30).map((b) => b.grid));
      expect([...kinds].sort()).toEqual(["square", "tri"]);
    }
  });

  it.each([
    ["보통", CONFIGS.normal],
    ["어려움", CONFIGS.hard],
    ["매우 어려움", CONFIGS["very-hard"]],
  ] as const)(
    "%s: 시드 300개 모두 기준을 채우고(다시 만들기 안에서), 정답대로 놓으면 다 찬다",
    (_name, cfg) => {
      for (let seed = 1; seed <= 300; seed++) {
        const built = buildBoard(createRng(seed), cfg);
        expect(built.ok, `시드 ${seed}`).toBe(true);
        expect(built.tries).toBeLessThanOrEqual(cfg.maxTries);
        // rules.board는 buildBoard의 판 그대로
        expect(rules.board(createRng(seed), cfg)).toEqual(built.board);
        const b = built.board;
        const g = gridOf(b);
        expect(b.target).toHaveLength(cfg.cells);
        expect(b.pieces.length).toBeGreaterThanOrEqual(cfg.pieces[0]);
        expect(b.pieces.length).toBeLessThanOrEqual(cfg.pieces[1]);
        for (const piece of b.pieces) {
          expect(piece.length).toBeGreaterThanOrEqual(cfg.pieceSize[0]);
          expect(piece.length).toBeLessThanOrEqual(cfg.pieceSize[1]);
        }
        // 막대 1개 이하, 돌려서 같은 모양 없음
        expect(b.pieces.filter((p) => isBar(g, p)).length).toBeLessThanOrEqual(1);
        expect(new Set(b.pieces.map((p) => canonicalKey(g, p))).size).toBe(b.pieces.length);
        // 풀이 1개 이상 maxSolutions 이하 (정답이 있으므로 0은 없다)
        expect(b.solutions).toBeGreaterThanOrEqual(1);
        expect(b.solutions).toBeLessThanOrEqual(cfg.maxSolutions);
        // 정답 칸이 목표 모양을 빈틈없이 한 번씩 덮는다
        const covered = b.answer.flatMap((pl, p) => pieceCells(b, p, pl)).map(key);
        expect(new Set(covered).size).toBe(covered.length);
        expect([...covered].sort()).toEqual(b.target.map(key).sort());
        expect(solve(b).doneAt).toBe(1_000);
      }
    },
  );

  it("처음 방향은 정답 방향과 다르다 (돌려도 같은 모양인 조각만 빼고)", () => {
    for (const b of boards(CONFIGS.normal, 20)) {
      const g = gridOf(b);
      b.pieces.forEach((piece, p) => {
        const symmetric = Array.from({ length: g.rotations }, (_, k) =>
          shapeKey(g, turn(g, piece, k)),
        ).every((s) => s === shapeKey(g, piece));
        if (!symmetric) expect(b.answer[p]![0]).not.toBe(0);
      });
    }
  });

  it("목표 모양에 구멍이 없다: 목표 모양 밖 틀 칸은 모두 바깥과 이어져 있다", () => {
    for (const b of boards(CONFIGS.hard, 20)) {
      const g = gridOf(b);
      const inTarget = new Set(b.target.map(key));
      // 목표 모양 둘레 넉넉한 범위에서 바깥 칸부터 채워 본다
      const xs = b.target.map((c) => g.origin(c)[0]);
      const ys = b.target.map((c) => g.origin(c)[1]);
      const lo = [Math.min(...xs) - 2, Math.min(...ys) - 2];
      const hi = [Math.max(...xs) + 2, Math.max(...ys) + 2];
      const inBox = (c: Cell) => {
        const [x, y] = g.origin(c);
        return x >= lo[0]! && x <= hi[0]! && y >= lo[1]! && y <= hi[1]!;
      };
      const start = g.shift(b.target[0]!, lo[0]! - g.origin(b.target[0]!)[0], 0);
      const seen = new Set([key(start)]);
      const queue: Cell[] = [start];
      for (let h = 0; h < queue.length; h++) {
        for (const n of g.neighbors(queue[h]!)) {
          if (!inBox(n) || inTarget.has(key(n)) || seen.has(key(n))) continue;
          seen.add(key(n));
          queue.push(n);
        }
      }
      // 목표 모양 칸의 이웃 중 목표 밖 칸은 모두 바깥에서 닿는다
      for (const c of b.target) {
        for (const n of g.neighbors(c)) {
          if (!inTarget.has(key(n))) expect(seen.has(key(n))).toBe(true);
        }
      }
    }
  });

  it("매우 어려움 판을 값으로 고정한다 (오늘의 도전 판이 이 값으로 정해진다. 바뀌면 지난 날 기록과 판이 달라진다)", () => {
    const sq = rules.board(createRng(2), CONFIGS["very-hard"]);
    expect(sq.grid).toBe("square");
    expect(sq.pieces.map((p) => p.length)).toEqual([6, 5, 6, 4, 6, 7, 4]);
    expect(sq.answer).toEqual([
      [3, 1, 1],
      [2, 2, 4],
      [3, 3, 2],
      [3, 2, 0],
      [2, 4, 0],
      [1, 6, 2],
      [1, 5, 4],
    ]);
    expect(sq.target.map(key).join(" ")).toBe(
      "526848 527872 528896 529920 530944 531968 526849 527873 528897 529921 530945 531969 526850 527874 528898 529922 530946 531970 525827 526851 527875 528899 529923 530947 531971 526852 527876 528900 529924 530948 531972 527877 528901 529925 530949 531973 530950 531974",
    );
    const tri = rules.board(createRng(9), CONFIGS["very-hard"]);
    expect(tri.grid).toBe("tri");
    expect(tri.pieces.map((p) => p.length)).toEqual([5, 6, 6, 5, 7, 5, 4]);
    expect(tri.answer).toEqual([
      [2, 1, -3],
      [4, -1, -3],
      [4, -2, -2],
      [4, 1, -2],
      [1, -1, -1],
      [4, 0, -1],
      [1, -1, 1],
    ]);
    expect(tri.target).toHaveLength(38);
  });

  it("어떤 난이도 이름이 와도 config는 유효한 값 (모르면 보통)", () => {
    expect(rules.config("hard")).toEqual(CONFIGS.hard);
    expect(rules.config("very-hard")).toEqual(CONFIGS["very-hard"]);
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });

  it("다시 만들 횟수를 넘기면 그중 기준에 가장 가까운 판이고, 그 판도 정답대로 놓으면 다 찬다", () => {
    // 풀이 0개 이하는 나올 수 없어 늘 기준 미달이다
    const cfg = { ...CONFIGS.normal, maxSolutions: 0, maxTries: 3 };
    const b = rules.board(createRng(3), cfg);
    expect(solve(b).doneAt).toBe(1_000);
  });
});

describe("도형 맞추기 풀이 세기", () => {
  // 2×2 판을 서로 다른 조각 둘로: 가로 막대 2칸 + 세로 막대 2칸은 같은 모양이라 쓰지 않으므로 L자 3칸 + 1칸
  const target: Cell[] = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  const ell: Cell[] = [
    [0, 0],
    [1, 0],
    [0, 1],
  ];
  const dot: Cell[] = [[0, 0]];

  it("2×2를 L자와 한 칸으로: 비는 구석 4곳마다 하나씩, 풀이 4개", () => {
    expect(countSolutions(square, target, [ell, dot], 10, 1_000)).toBe(4);
  });

  it("limit개에서 멈추고, 탐색 상한을 넘으면 -1", () => {
    expect(countSolutions(square, target, [ell, dot], 2, 1_000)).toBe(2);
    expect(countSolutions(square, target, [ell, dot], 10, 1)).toBe(-1);
  });

  it("조각 칸 수가 모자라면 풀이 0개", () => {
    expect(countSolutions(square, target, [ell], 10, 1_000)).toBe(0);
  });
});

describe("도형 맞추기 수·채점", () => {
  const board = rules.board(createRng(11), CONFIGS.normal);
  const [a, b] = solution(board);

  it("정답 자리에 놓으면 그 조각만 놓인다", () => {
    const p = rules.move(board, rules.start(board), a, 500);
    expect(p.at[a!.p]).toEqual([a!.r, a!.x, a!.y]);
    expect(p.at.filter((x) => x !== null)).toHaveLength(1);
    expect(p.doneAt).toBeNull();
  });

  it("목표 모양 밖, 다른 조각과 겹치는 자리, 모양이 틀린 수는 무시한다", () => {
    const start = rules.start(board);
    const placed = rules.move(board, start, a, 500);
    // 판 밖으로 멀리
    expect(rules.move(board, start, { ...a, x: 40, y: 40 }, 500)).toBe(start);
    // 놓인 조각 a 자리에 b를 같은 방향으로 겹쳐 놓기 (a 칸과 하나라도 겹치면 무시)
    const overlap = { p: b!.p, r: a!.r, x: a!.x, y: a!.y };
    const bCells = pieceCells(board, b!.p, [overlap.r, overlap.x, overlap.y]).map(key);
    const aCells = new Set(pieceCells(board, a!.p, [a!.r, a!.x, a!.y]).map(key));
    if (bCells.some((k) => aCells.has(k)))
      expect(rules.move(board, placed, overlap, 600)).toBe(placed);
    for (const bad of [
      null,
      { p: 99, r: 0, x: 0, y: 0 },
      { p: 0, r: 9, x: 0, y: 0 },
      { p: 0, r: 0.5, x: 0, y: 0 },
      { p: 0, r: 0, x: 999, y: 0 },
      { p: 0, out: "yes" },
    ]) {
      expect(rules.move(board, placed, bad, 600)).toBe(placed);
    }
  });

  it("놓인 조각을 다시 놓으면 옮기고, 빼면 보관함으로 (보관함에 있는 조각을 빼면 그대로)", () => {
    const start = rules.start(board);
    expect(rules.move(board, start, { p: 0, out: true }, 100)).toBe(start);
    const placed = rules.move(board, start, a, 100);
    const out = rules.move(board, placed, { p: a!.p, out: true }, 200);
    expect(out.at[a!.p]).toBeNull();
    // 옮기기: 같은 조각을 정답 자리에 다시 놓아도 자기 자신과는 겹치지 않는다
    const again = rules.move(board, placed, a, 300);
    expect(again.at[a!.p]).toEqual([a!.r, a!.x, a!.y]);
  });

  it("다 채운 시각을 doneAt에 남기고, 다 채운 뒤의 수는 무시한다", () => {
    const done = solve(board, 23_456);
    expect(done.doneAt).toBe(23_456);
    expect(rules.done(board, done)).toBe(true);
    expect(rules.move(board, done, { p: 0, out: true }, 24_000)).toBe(done);
  });

  it("결과: 채운 시간은 1/100초로 내리고, 못 채우면 탈락(공동 꼴찌)", () => {
    expect(rules.result(board, solve(board, 23_456))).toEqual({ value: 23_450 });
    expect(rules.result(board, rules.start(board))).toEqual({ value: 0, eliminated: true });
    expect(rules.done(board, rules.start(board))).toBe(false);
  });
});
