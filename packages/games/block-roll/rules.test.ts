// 블록 굴리기 규칙 (docs/GAMES.md "블록 굴리기", SPEC M5-68, Q104)
import { createRng, rankByValue } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  type Block,
  type BlockRollBoard,
  type BlockRollPlay,
  CONFIGS,
  DIRS,
  type Dir,
  cellsOf,
  roll,
  rules,
  solve,
} from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board(createRng(1), cfg);

/** 수열을 차례로 둔다 (i번째 수는 i초에 받은 것으로) */
function playMoves(b: BlockRollBoard, moves: readonly unknown[], from = rules.start(b)) {
  return moves.reduce<BlockRollPlay>((p, m, i) => rules.move(b, p, m, (i + 1) * 1000), from);
}

/** 손으로 만든 작은 무대: 한 줄 5칸, 시작 (0,0), 구멍 (3,0). 오른쪽 두 번이면 도착 */
const line: BlockRollBoard = {
  w: 5,
  h: 1,
  tiles: [0, 1, 2, 3, 4],
  start: { x: 0, y: 0 },
  goal: { x: 3, y: 0 },
  minMoves: 2,
};

describe("block-roll 계약", () => {
  it("판형 계약 테스트를 통과한다 (done 훅·allDoneEndSec 포함)", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (_b, rng) => DIRS[rng.int(0, DIRS.length - 1)],
      }),
    ).toEqual([]);
  });
});

describe("굴리기", () => {
  it("세운 블록·누운 블록의 자세 전이 12가지", () => {
    const s: Block = { x: 5, y: 5, o: "S" };
    const x: Block = { x: 5, y: 5, o: "X" };
    const y: Block = { x: 5, y: 5, o: "Y" };
    expect(DIRS.map((d) => roll(s, d))).toEqual([
      { x: 5, y: 6, o: "Y" }, // up
      { x: 5, y: 3, o: "Y" }, // down
      { x: 3, y: 5, o: "X" }, // left
      { x: 6, y: 5, o: "X" }, // right
    ]);
    expect(DIRS.map((d) => roll(x, d))).toEqual([
      { x: 5, y: 6, o: "X" },
      { x: 5, y: 4, o: "X" },
      { x: 4, y: 5, o: "S" },
      { x: 7, y: 5, o: "S" },
    ]);
    expect(DIRS.map((d) => roll(y, d))).toEqual([
      { x: 5, y: 7, o: "S" },
      { x: 5, y: 4, o: "S" },
      { x: 4, y: 5, o: "Y" },
      { x: 6, y: 5, o: "Y" },
    ]);
  });

  it("반대 방향으로 굴리면 제자리로 돌아온다", () => {
    const opposite: Record<Dir, Dir> = { up: "down", down: "up", left: "right", right: "left" };
    for (const o of ["S", "X", "Y"] as const) {
      for (const d of DIRS) {
        expect(roll(roll({ x: 4, y: 4, o }, d), opposite[d])).toEqual({ x: 4, y: 4, o });
      }
    }
  });

  it("세워서 구멍에 서면 도착하고 도착 시각을 적는다", () => {
    const p = playMoves(line, ["right", "right"]);
    expect(p).toEqual({ x: 3, y: 0, o: "S", falls: 0, doneAt: 2000 });
    expect(rules.done(line, p)).toBe(true);
  });

  it("누워서 구멍에 걸치면 그냥 지나간다 (도착 아님)", () => {
    const p = playMoves({ ...line, goal: { x: 2, y: 0 } }, ["right"]); // (1,0)~(2,0) 누움
    expect(p).toMatchObject({ x: 1, o: "X", doneAt: null });
  });

  it("한 칸만 밖이어도 떨어진다: 시작 칸·세운 자세로, 낙하 +1. 시간은 그대로 흐른다", () => {
    // 세운 채 왼쪽: (-2,0)~(-1,0) 둘 다 밖
    expect(playMoves(line, ["left"])).toEqual({ x: 0, y: 0, o: "S", falls: 1, doneAt: null });
    // 가로로 누운 (1,0)~(2,0)에서 위로: 한 줄 무대라 밖
    expect(playMoves(line, ["right", "up"])).toEqual({
      x: 0,
      y: 0,
      o: "S",
      falls: 1,
      doneAt: null,
    });
    // 끝에서 한 칸만 걸친 경우: 5칸 줄 끝 (4,0)에 세우고 오른쪽 → (5,0)~(6,0)
    const edge: BlockRollBoard = { ...line, tiles: [0, 1, 2, 3], goal: { x: 0, y: 0 } };
    const half = rules.move(edge, { x: 3, y: 0, o: "X", falls: 0, doneAt: null }, "left", 1000); // (2,0) 세움
    expect(half).toMatchObject({ x: 2, o: "S", falls: 0 });
    // (3,0) 세움에서 오른쪽 → (4,0)~(5,0): (4,0)은 타일이 아니고 (5,0)은 무대 밖
    expect(rules.move(edge, { x: 3, y: 0, o: "S", falls: 2, doneAt: null }, "right", 1000)).toEqual(
      {
        x: 0,
        y: 0,
        o: "S",
        falls: 3,
        doneAt: null,
      },
    );
    // 누운 블록의 한 칸만 타일 밖: 2줄 무대에서 (1,0)~(1,1) 세로 누움을 오른쪽으로 → (2,0) 타일, (2,1) 빈칸
    const twoRows: BlockRollBoard = {
      w: 3,
      h: 2,
      tiles: [0, 1, 2, 3, 4],
      start: { x: 0, y: 0 },
      goal: { x: 0, y: 0 },
      minMoves: 0,
    };
    expect(
      rules.move(twoRows, { x: 1, y: 0, o: "Y", falls: 0, doneAt: null }, "right", 1000),
    ).toMatchObject({
      x: 0,
      y: 0,
      o: "S",
      falls: 1,
    });
  });

  it("도착 뒤의 수, 방향이 아닌 수는 play 그대로", () => {
    const done = playMoves(line, ["right", "right"]);
    expect(rules.move(line, done, "left", 9000)).toBe(done);
    const p0 = rules.start(line);
    for (const bad of [null, undefined, 3, "UP", "", { dir: "up" }, ["up"]]) {
      expect(rules.move(line, p0, bad, 1000)).toBe(p0);
    }
  });
});

describe("무대 생성", () => {
  it("같은 시드면 같은 무대", () => {
    expect(rules.board(createRng(1), cfg)).toEqual(board);
    expect(rules.board(createRng(2), cfg)).not.toEqual(board);
  });

  for (const [difficulty, c] of Object.entries(CONFIGS)) {
    const range = Number.isFinite(c.maxMoves)
      ? `${c.minMoves}~${c.maxMoves}수`
      : `${c.minMoves}수 이상`;
    it(`${difficulty}: 시드 300개 모두 풀 수 있고 최단 해가 ${range}, 무대 ${c.w}×${c.h} 안`, () => {
      for (let seed = 1; seed <= 300; seed++) {
        const b = rules.board(createRng(seed), c);
        expect(b.w).toBe(c.w);
        expect(b.h).toBe(c.h);
        expect(b.tiles.every((n) => n >= 0 && n < c.w * c.h)).toBe(true);
        expect(b.tiles).toContain(b.start.y * c.w + b.start.x);
        expect(b.tiles).toContain(b.goal.y * c.w + b.goal.x);
        expect(b.minMoves).toBeGreaterThanOrEqual(c.minMoves);
        expect(b.minMoves).toBeLessThanOrEqual(c.maxMoves);
        const path = solve(b);
        expect(path).toHaveLength(b.minMoves);
        // 해답대로 두면 떨어지지 않고 도착한다
        expect(playMoves(b, path!)).toMatchObject({ falls: 0, x: b.goal.x, y: b.goal.y, o: "S" });
      }
    });
  }

  it("어려움은 보통보다 무대가 넓다", () => {
    const hard = rules.board(createRng(1), CONFIGS.hard);
    expect([hard.w, hard.h]).toEqual([12, 7]);
    expect([board.w, board.h]).toEqual([9, 5]);
  });

  it("어려움 무대는 보통 변경(M5-72)·상한 18수(M10-47-6) 전과 같다", () => {
    const hard = rules.board(createRng(1), CONFIGS.hard);
    expect(hard.minMoves).toBe(14);
    expect(hard.start).toEqual({ x: 1, y: 4 });
    expect(hard.goal).toEqual({ x: 10, y: 6 });
    expect(hard.tiles.join(",")).toBe(
      "34,35,37,38,39,45,46,47,49,50,51,53,54,55,56,57,58,59,61,62,63,64,65,66,67,70,71,73,74,75,76,77,78,82,83",
    );
    const hard77 = rules.board(createRng(77), CONFIGS.hard);
    expect([hard77.minMoves, hard77.goal, hard77.tiles.length]).toEqual([14, { x: 9, y: 1 }, 32]);
  });

  it("보통 무대는 매우 어려움을 더한 뒤(M10-47-2)에도 같다", () => {
    expect(board.minMoves).toBe(12);
    expect(board.start).toEqual({ x: 1, y: 4 });
    expect(board.goal).toEqual({ x: 1, y: 1 });
    expect(board.tiles.join(",")).toBe(
      "10,11,12,13,14,15,16,21,22,24,25,28,29,30,31,32,33,34,37,38,39,41,42,43",
    );
  });

  it("매우 어려움(오늘의 도전, SPEC Q131)은 어려움보다 무대가 넓다: 15×9", () => {
    const veryHard = rules.board(createRng(1), CONFIGS["very-hard"]);
    expect([veryHard.w, veryHard.h]).toEqual([15, 9]);
    expect(veryHard.w * veryHard.h).toBeGreaterThan(CONFIGS.hard.w * CONFIGS.hard.h);
  });

  it("매우 어려움 무대를 값으로 고정한다 (오늘의 도전 판이 이 값으로 정해진다. 바뀌면 지난 날 기록과 판이 달라진다)", () => {
    const vh1 = rules.board(createRng(1), CONFIGS["very-hard"]);
    expect(vh1.minMoves).toBe(35);
    expect(vh1.start).toEqual({ x: 1, y: 5 });
    expect(vh1.goal).toEqual({ x: 2, y: 8 });
    expect(vh1.tiles.join(",")).toBe(
      "11,12,13,21,22,23,24,25,26,27,28,29,43,44,58,59,62,63,74,76,77,78,88,89,91,92,93,102,103,104,106,112,113,114,115,116,117,118,121,122,123,124,125,126,127,128,129,130,131,132,133",
    );
    const vh77 = rules.board(createRng(77), CONFIGS["very-hard"]);
    // 20~35수로 바꾼 뒤(M10-47-6) 시드 1은 같고(처음 판이 35수), 77은 처음 20수 이상인 판이 23수라 바뀌었다
    expect([vh77.minMoves, vh77.start, vh77.goal, vh77.tiles.length]).toEqual([
      23,
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      53,
    ]);
  });

  it("maxTries 안에 범위를 못 맞추면 범위에서 가장 가까운 무대 (같으면 먼저 나온 것)", () => {
    // 같은 난수로 한 번씩 만든 후보 5개 = board()가 차례로 만드는 무대
    const rng = createRng(5);
    const one = { ...cfg, minMoves: 0, maxMoves: Infinity, maxTries: 1 };
    const moves = Array.from({ length: 5 }, () => rules.board(rng, one).minMoves);
    expect(new Set(moves).size).toBeGreaterThan(1);
    const pick = (minMoves: number, maxMoves: number) =>
      rules.board(createRng(5), { ...cfg, minMoves, maxMoves, maxTries: 5 }).minMoves;
    // 아무도 못 닿는 범위: 위로 벗어나면 가장 긴 것, 아래로 벗어나면 가장 짧은 것
    expect(pick(99, 99)).toBe(Math.max(...moves));
    expect(pick(1, 1)).toBe(Math.min(...moves));
  });

  it("어떤 난이도 이름이 와도 config는 유효한 값 (모르면 보통)", () => {
    expect(rules.config("hard")).toEqual(CONFIGS.hard);
    expect(rules.config("very-hard")).toEqual(CONFIGS["very-hard"]);
    expect(rules.config("easy")).toEqual(CONFIGS.normal);
  });

  it("solve는 중간 자리에서도 남은 최단 수열을 낸다", () => {
    const path = solve(board)!;
    const mid = playMoves(board, path.slice(0, 3));
    expect(solve(board, mid)).toEqual(path.slice(3));
    expect(cellsOf({ x: 1, y: 1, o: "Y" })).toEqual([
      [1, 1],
      [1, 2],
    ]);
  });
});

describe("순위", () => {
  const rank = (plays: Record<string, BlockRollPlay>) =>
    rankByValue(
      Object.entries(plays).map(([playerId, p]) => ({ playerId, ...rules.result(line, p) })),
      manifest.scoring.order,
      manifest.scoring.tieBreak,
    );
  const arrived = (doneAt: number, falls: number): BlockRollPlay => ({
    x: 3,
    y: 0,
    o: "S",
    falls,
    doneAt,
  });
  const notYet: BlockRollPlay = { x: 0, y: 0, o: "S", falls: 0, doneAt: null };

  it("도착 시간이 빠른 순. value는 1/100초로 내린 ms, atMs는 낙하 횟수", () => {
    expect(rules.result(line, arrived(12_349, 2))).toEqual({ value: 12_340, atMs: 2 });
    expect(rank({ a: arrived(20_000, 0), b: arrived(15_000, 5) })).toEqual([
      { playerId: "b", rank: 1, value: 15_000 },
      { playerId: "a", rank: 2, value: 20_000 },
    ]);
  });

  it("1/100초까지 같으면 낙하가 적은 쪽이 위, 낙하도 같으면 공동", () => {
    expect(rank({ a: arrived(12_341, 3), b: arrived(12_349, 1), c: arrived(12_345, 1) })).toEqual([
      { playerId: "b", rank: 1, value: 12_340 },
      { playerId: "c", rank: 1, value: 12_340 },
      { playerId: "a", rank: 3, value: 12_340 },
    ]);
  });

  it("1/100초가 다르면 낙하와 상관없이 빠른 쪽이 위", () => {
    expect(rank({ a: arrived(12_350, 0), b: arrived(12_349, 9) })).toEqual([
      { playerId: "b", rank: 1, value: 12_340 },
      { playerId: "a", rank: 2, value: 12_350 },
    ]);
  });

  it("못 넣은 사람은 낙하와 상관없이 전부 공동 꼴찌 (탈락, 0점)", () => {
    expect(rules.result(line, notYet)).toEqual({ value: 0, eliminated: true });
    expect(rank({ a: notYet, b: arrived(30_000, 4), c: { ...notYet, falls: 7 } })).toEqual([
      { playerId: "b", rank: 1, value: 30_000 },
      { playerId: "a", rank: 3, value: 0, eliminated: true },
      { playerId: "c", rank: 3, value: 0, eliminated: true },
    ]);
  });

  it("혼자: 도착하면 1등, 못 넣으면 탈락 표시", () => {
    expect(rank({ me: arrived(9_990, 0) })).toEqual([{ playerId: "me", rank: 1, value: 9_990 }]);
    expect(rank({ me: notYet })).toEqual([{ playerId: "me", rank: 1, value: 0, eliminated: true }]);
  });

  it("done은 도착했는지", () => {
    expect(rules.done(line, notYet)).toBe(false);
    expect(rules.done(line, arrived(1000, 0))).toBe(true);
  });
});
