import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  CONFIGS,
  CORNER,
  connected,
  DOWN,
  flow,
  LEFT,
  type PipeConnectBoard,
  RIGHT,
  rotate,
  rules,
  solution,
  STRAIGHT,
  tapsTo,
  TEE,
  UP,
} from "./rules";

const boards = (difficulty: "normal" | "hard", count: number) =>
  Array.from({ length: count }, (_, i) => rules.board(createRng(i + 1), CONFIGS[difficulty]));

/** 정답대로 눌러 본다 (이으면 뒤 수는 무시된다) */
function play(board: PipeConnectBoard, taps: number[], atMs = 1_000) {
  let p = rules.start(board);
  for (const cell of taps) p = rules.move(board, p, { cell }, atMs);
  return p;
}

describe("파이프 연결 계약", () => {
  it("판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (b, rng) => ({ cell: rng.int(0, b.n * b.n - 1) }),
        moves: 60,
      }),
    ).toEqual([]);
  });
});

describe("파이프 연결 타일", () => {
  it("시계 방향 90도: 위 → 오른쪽 → 아래 → 왼쪽 → 위", () => {
    expect(rotate(UP)).toBe(RIGHT);
    expect(rotate(RIGHT)).toBe(DOWN);
    expect(rotate(DOWN)).toBe(LEFT);
    expect(rotate(LEFT)).toBe(UP);
    expect(rotate(CORNER)).toBe(RIGHT | DOWN);
    expect(rotate(TEE)).toBe(RIGHT | DOWN | LEFT);
  });

  it("돌려서 되는 최소 횟수, 직선은 두 번이면 제자리라 0~1번, 종류가 다르면 -1", () => {
    expect(tapsTo(CORNER, CORNER)).toBe(0);
    expect(tapsTo(CORNER, LEFT | UP)).toBe(3);
    expect(tapsTo(STRAIGHT, RIGHT | LEFT)).toBe(1);
    expect(tapsTo(RIGHT | LEFT, STRAIGHT)).toBe(1);
    expect(tapsTo(STRAIGHT, CORNER)).toBe(-1);
  });

  it("물은 시작 칸이 왼쪽으로 열려 있어야 들어오고, 서로 맞은 구멍으로만 흐른다", () => {
    // 2×2, 시작 줄 0·끝 줄 1. 손으로 만든 길: (0,0) 왼·오른 → (0,1) 왼·아래 → (1,1) 위·오른. (1,0)은 길 밖
    const b = { n: 2, startRow: 0, endRow: 1 };
    const cells = [LEFT | RIGHT, LEFT | DOWN, STRAIGHT, UP | RIGHT];
    expect(flow(b, cells)).toEqual([true, true, false, true]);
    expect(connected(b, cells)).toBe(true);
    // 시작 칸이 왼쪽으로 닫히면 물이 하나도 없다
    expect(flow(b, [UP | DOWN, LEFT | DOWN, STRAIGHT, UP | RIGHT])).toEqual([
      false,
      false,
      false,
      false,
    ]);
    // 끝 칸에 물이 닿아도 오른쪽이 막혀 있으면 아직 아니다
    expect(connected(b, [LEFT | RIGHT, LEFT | DOWN, STRAIGHT, UP | LEFT])).toBe(false);
  });
});

describe("파이프 연결 판", () => {
  for (const difficulty of ["normal", "hard"] as const) {
    const cfg = CONFIGS[difficulty];
    describe(`난이도 ${difficulty} (${cfg.n}×${cfg.n})`, () => {
      const list = boards(difficulty, 200);

      it("같은 시드면 같은 판 (인원과 상관없다)", () => {
        expect(rules.board(createRng(7), cfg)).toEqual(rules.board(createRng(7), cfg));
        expect(list[0]!.n).toBe(cfg.n);
        expect(list[0]!.cells).toHaveLength(cfg.n * cfg.n);
      });

      it("끝 칸은 처음에 오른쪽(끝 관 쪽)이 막혀 있고, 처음 판은 이어져 있지 않다", () => {
        for (const b of list) {
          const end = b.endRow * b.n + b.n - 1;
          expect(b.cells[end]! & RIGHT).toBe(0);
          expect(connected(b, b.cells)).toBe(false);
        }
      });

      it("정답 길은 시작 칸에서 끝 칸까지 맞닿은 칸으로 이어지고, 정답대로 돌리면 이어진다", () => {
        for (const b of list) {
          expect(b.path[0]).toBe(b.startRow * b.n);
          expect(b.path.at(-1)).toBe(b.endRow * b.n + b.n - 1);
          for (let i = 1; i < b.path.length; i++) {
            const [a, c] = [b.path[i - 1]!, b.path[i]!];
            const d =
              Math.abs(Math.floor(a / b.n) - Math.floor(c / b.n)) + Math.abs((a % b.n) - (c % b.n));
            expect(d).toBe(1);
          }
          const answer = b.cells.map((m, k) => (b.answer[k] ? b.answer[k]! : m));
          expect(connected(b, answer)).toBe(true);
          expect(play(b, solution(b)).doneAt).toBe(1_000);
        }
      });

      it(`기준을 채운다: 정답 길 ${cfg.minLen}칸 이상, 최소 탭 ${cfg.minTaps} 이상 (taps는 solution 길이와 같다)`, () => {
        for (const b of list) {
          expect(b.path.length).toBeGreaterThanOrEqual(cfg.minLen);
          expect(b.taps).toBeGreaterThanOrEqual(cfg.minTaps);
          expect(solution(b)).toHaveLength(b.taps);
        }
      });
    });
  }

  it("다시 만들 횟수를 넘기면 그중 기준에 가장 가까운 판이고, 그 판도 정답대로 돌리면 이어진다", () => {
    // 5×5에서 정답 길 25칸·탭 60은 채울 수 없다 → 3번 만들고 가장 가까운 판
    const cfg = { n: 5, minLen: 25, teePct: 25, minTaps: 60, maxTries: 3 };
    const rng = createRng(3);
    const built = rules.board(rng, cfg);
    const gapOf = (b: PipeConnectBoard) =>
      Math.max(cfg.minLen - b.path.length, 0) + Math.max(cfg.minTaps - b.taps, 0);
    // 첫 판만 만든 결과보다 멀 수 없다
    const one = rules.board(createRng(3), { ...cfg, maxTries: 1 });
    expect(gapOf(built)).toBeGreaterThan(0);
    expect(gapOf(built)).toBeLessThanOrEqual(gapOf(one));
    expect(play(built, solution(built)).doneAt).toBe(1_000);
  });

  it("세 갈래 비율: 어려움 판의 길 밖 칸에 세 갈래가 보통보다 많다", () => {
    const tees = (difficulty: "normal" | "hard") => {
      let tee = 0;
      let other = 0;
      for (const b of boards(difficulty, 100)) {
        const onPath = new Set(b.path);
        b.cells.forEach((m, k) => {
          if (onPath.has(k)) return;
          if (tapsTo(m, TEE) >= 0) tee++;
          else other++;
        });
      }
      return tee / (tee + other);
    };
    expect(tees("normal")).toBeGreaterThan(0.18);
    expect(tees("normal")).toBeLessThan(0.32);
    expect(tees("hard")).toBeGreaterThan(0.33);
    expect(tees("hard")).toBeLessThan(0.47);
  });
});

describe("파이프 연결 수·채점", () => {
  const board = rules.board(createRng(1), CONFIGS.normal);

  it("누른 칸만 시계 방향으로 90도 돈다 (판의 처음 타일은 바뀌지 않는다)", () => {
    const p0 = rules.start(board);
    const p1 = rules.move(board, p0, { cell: 3 }, 500);
    expect(p1.cells[3]).toBe(rotate(p0.cells[3]!));
    p1.cells.forEach((m, k) => k !== 3 && expect(m).toBe(p0.cells[k]));
    expect(board.cells).toEqual(p0.cells);
    expect(p1.doneAt).toBeNull();
  });

  it("범위 밖·모양이 틀린 수는 무시한다", () => {
    const p0 = rules.start(board);
    for (const bad of [
      null,
      3,
      "3",
      {},
      { cell: -1 },
      { cell: 25 },
      { cell: 1.5 },
      { cell: "2" },
    ]) {
      expect(rules.move(board, p0, bad, 500)).toBe(p0);
    }
  });

  it("이은 시각을 doneAt에 남기고, 이은 뒤의 수는 무시한다", () => {
    const taps = solution(board);
    const before = play(board, taps.slice(0, -1), 1_000);
    expect(before.doneAt).toBeNull();
    const done = rules.move(board, before, { cell: taps.at(-1) }, 23_456);
    expect(done.doneAt).toBe(23_456);
    expect(rules.done(board, done)).toBe(true);
    expect(rules.move(board, done, { cell: 0 }, 24_000)).toBe(done);
  });

  it("결과: 이은 시간은 1/100초로 내리고, 못 이으면 탈락(공동 꼴찌)", () => {
    const done = { cells: board.cells, doneAt: 23_456 };
    expect(rules.result(board, done)).toEqual({ value: 23_450 });
    expect(rules.result(board, rules.start(board))).toEqual({ value: 0, eliminated: true });
    expect(rules.done(board, rules.start(board))).toBe(false);
  });
});
