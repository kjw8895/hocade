import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  adjacent,
  CONFIGS,
  dragCell,
  isComplete,
  neighbors,
  type OneStrokeBoard,
  openCount,
  rules,
  stepDir,
  tapCell,
  trapIndex,
} from "./rules";

type Difficulty = keyof typeof CONFIGS;
const DIFFICULTIES = Object.keys(CONFIGS) as Difficulty[];

const boards = (difficulty: Difficulty, count: number) =>
  Array.from({ length: count }, (_, i) => rules.board(createRng(i + 1), CONFIGS[difficulty]));

/** 손으로 만든 3×3 판: 가운데(4)가 막혔다. 시작은 0, 정답은 둘레를 한 바퀴 */
const RING: OneStrokeBoard = {
  n: 3,
  start: 0,
  end: null,
  blocked: [4],
  path: [0, 1, 2, 5, 8, 7, 6, 3],
  trap: 100,
  retries: 0,
};

/** RING에 끝 칸(3)을 정한 판 (매우 어려움처럼). 정답은 0에서 시계 방향으로 돌아 3에서 끝 */
const RING_END: OneStrokeBoard = { ...RING, end: 3 };

describe("한붓그리기 계약", () => {
  it("판형 계약 테스트를 통과한다 (무작위 수와 정답 줄을 섞어 둔다)", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (b, rng) =>
          rng.int(0, 3) === 0
            ? { path: b.path }
            : { path: Array.from({ length: rng.int(0, 8) }, () => rng.int(-1, b.n * b.n)) },
        moves: 40,
      }),
    ).toEqual([]);
  });

  it("방 난이도는 보통·어려움, 매우 어려움은 매니페스트에만 있다 (오늘의 도전 전용, SPEC Q130)", () => {
    expect(manifest.difficulties).toEqual(["normal", "hard", "very-hard"]);
    expect(rules.config("normal").n).toBe(5);
    expect(rules.config("hard").n).toBe(6);
    expect(rules.config("very-hard").n).toBe(8);
    // 끝 칸은 매우 어려움만 정한다
    expect([CONFIGS.normal, CONFIGS.hard, CONFIGS["very-hard"]].map((c) => c.fixedEnd)).toEqual([
      false,
      false,
      true,
    ]);
    // 모르는 난이도는 기본(보통)
    expect(rules.config("nope")).toBe(CONFIGS.normal);
  });
});

describe("한붓그리기 칸", () => {
  it("이웃은 위·아래·왼쪽·오른쪽 순서이고 판 밖은 없다", () => {
    expect(neighbors(3, 4)).toEqual([1, 7, 3, 5]);
    expect(neighbors(3, 0)).toEqual([3, 1]);
    expect(neighbors(3, 8)).toEqual([5, 7]);
    expect(adjacent(3, 2, 3)).toBe(false); // 줄이 바뀌는 옆 번호는 맞닿지 않는다
    expect(adjacent(3, 2, 5)).toBe(true);
  });

  it("함정 지수: 둘레 한 바퀴만 있는 판은 어떻게 그어도 완성이라 100", () => {
    expect(trapIndex(createRng(1), RING, 50)).toBe(100);
  });
});

describe("한붓그리기 완성 줄 검사", () => {
  it("시작 칸에서 막힌 칸을 뺀 모든 칸을 맞닿은 칸으로 한 번씩 지나면 완성", () => {
    expect(isComplete(RING, RING.path)).toBe(true);
    // 반대 방향으로 돌아도 완성 (끝 칸은 자유)
    expect(isComplete(RING, [0, 3, 6, 7, 8, 5, 2, 1])).toBe(true);
  });

  it("틀린 줄은 완성이 아니다", () => {
    const bad: [string, unknown][] = [
      ["시작 칸이 다름", [1, 0, 3, 6, 7, 8, 5, 2]],
      ["맞닿지 않은 칸으로 건너뜀", [0, 1, 2, 3, 6, 7, 8, 5]],
      ["막힌 칸을 지남", [0, 1, 4, 7, 6, 3, 8, 5]],
      ["같은 칸을 두 번", [0, 1, 2, 5, 8, 7, 6, 7]],
      ["덜 채움", [0, 1, 2, 5, 8, 7, 6]],
      ["더 김", [...RING.path, 0]],
      ["판 밖 번호", [0, 1, 2, 5, 8, 7, 6, 9]],
      ["정수가 아님", [0, 1, 2, 5, 8, 7, 6, 3.5]],
      ["배열이 아님", "0,1,2"],
      ["없음", undefined],
    ];
    for (const [why, path] of bad) expect(isComplete(RING, path), why).toBe(false);
  });
});

describe("한붓그리기 끝 칸 (매우 어려움, M5-99)", () => {
  it("끝 칸이 있으면 끝 칸에서 끝난 줄만 완성이다", () => {
    expect(isComplete(RING_END, [0, 1, 2, 5, 8, 7, 6, 3])).toBe(true);
    // 끝 칸이 없으면 맞는 반대 방향 줄도, 끝 칸(3)이 아닌 1에서 끝나므로 아니다
    expect(isComplete(RING_END, [0, 3, 6, 7, 8, 5, 2, 1])).toBe(false);
  });

  it("끝 칸은 마지막 한 칸일 때만 들어간다 (누르기·끌기·방향키)", () => {
    expect(tapCell(RING_END, [0], 3)).toEqual([0]);
    expect(dragCell(RING_END, [0], 3)).toEqual([0]);
    expect(stepDir(RING_END, [0], "down")).toEqual([0]);
    const last = [0, 1, 2, 5, 8, 7, 6];
    expect(tapCell(RING_END, last, 3)).toEqual([...last, 3]);
    expect(stepDir(RING_END, last, "up")).toEqual([...last, 3]);
  });

  it("함정 지수: 끝 칸에서 끝나야 성공으로 센다", () => {
    // 끝 칸을 마지막에만 들어가므로 0에서 1 쪽으로만 가고, 한 바퀴 돌아 3에서 끝난다
    expect(trapIndex(createRng(1), RING_END, 50)).toBe(100);
    // 끝 칸을 1로 정하면: 0에서 1을 피해 3 쪽으로 돌아 1에서 끝나야 한다 (이 판은 그 한 길뿐이라 늘 성공)
    expect(trapIndex(createRng(1), { ...RING, end: 1 }, 50)).toBe(100);
    // 끝 칸을 막다른 길 가운데(5)로 정하면 끝까지 지나 5에서 끝날 수 없다
    expect(trapIndex(createRng(1), { ...RING, end: 5 }, 50)).toBe(0);
  });

  it("매우 어려움만 끝 칸이 있고, 만든 줄의 마지막 칸이다", () => {
    for (let s = 1; s <= 50; s++) {
      expect(rules.board(createRng(s), CONFIGS.normal).end).toBeNull();
      expect(rules.board(createRng(s), CONFIGS.hard).end).toBeNull();
      const b = rules.board(createRng(s), CONFIGS["very-hard"]);
      expect(b.end).toBe(b.path[b.path.length - 1]);
      expect(rules.move(b, rules.start(), { path: b.path }, 1234).doneAt).toBe(1234);
      // 같은 칸을 지나도 끝 칸이 아닌 곳에서 끝나는 줄(거꾸로 그은 줄은 시작 칸이 달라 애초에 아님)은 무시
      expect(rules.move(b, rules.start(), { path: b.path.slice(0, -1) }, 1234).doneAt).toBeNull();
    }
  });
});

describe("한붓그리기 그리는 중인 줄 (씬)", () => {
  it("누르기: 줄 끝의 옆 빈칸이면 잇고, 지나온 칸이면 거기까지 되돌리고, 그 밖은 그대로", () => {
    let p = [0];
    p = tapCell(RING, p, 1);
    p = tapCell(RING, p, 2);
    p = tapCell(RING, p, 5);
    expect(p).toEqual([0, 1, 2, 5]);
    expect(tapCell(RING, p, 4)).toBe(p); // 막힌 칸
    expect(tapCell(RING, p, 6)).toBe(p); // 줄 끝과 안 맞닿음
    expect(tapCell(RING, p, 5)).toBe(p); // 줄 끝
    expect(tapCell(RING, p, 1)).toEqual([0, 1]);
    expect(tapCell(RING, p, 0)).toEqual([0]); // 시작 칸을 누르면 처음부터
  });

  it("끌기: 바로 앞 칸으로 돌아가면 한 칸 되돌리고, 더 앞 칸은 그대로", () => {
    const p = [0, 1, 2, 5];
    expect(dragCell(RING, p, 2)).toEqual([0, 1, 2]);
    expect(dragCell(RING, p, 8)).toEqual([0, 1, 2, 5, 8]);
    expect(dragCell(RING, p, 1)).toBe(p);
    expect(dragCell(RING, [0], 0)).toEqual([0]);
  });

  it("방향키: 그 쪽 칸으로 끌기와 같고, 판 밖이면 그대로", () => {
    let p = [0];
    expect(stepDir(RING, p, "up")).toBe(p);
    expect(stepDir(RING, p, "left")).toBe(p);
    p = stepDir(RING, p, "right");
    p = stepDir(RING, p, "right");
    p = stepDir(RING, p, "down");
    expect(p).toEqual([0, 1, 2, 5]);
    expect(stepDir(RING, p, "left")).toBe(p); // 막힌 가운데
    expect(stepDir(RING, p, "up")).toEqual([0, 1, 2]); // 바로 앞 칸 → 되돌림
  });
});

describe("한붓그리기 판", () => {
  for (const difficulty of DIFFICULTIES) {
    const cfg = CONFIGS[difficulty];
    describe(`난이도 ${difficulty} (${cfg.n}×${cfg.n})`, () => {
      const list = boards(difficulty, 300);

      it("같은 시드면 같은 판", () => {
        expect(rules.board(createRng(7), cfg)).toEqual(rules.board(createRng(7), cfg));
        expect(list[0]!.n).toBe(cfg.n);
      });

      it("시드 300개 모두 풀 수 있다: 만든 줄이 그대로 완성 줄이다", () => {
        for (const b of list) {
          expect(b.path[0]).toBe(b.start);
          expect(isComplete(b, b.path)).toBe(true);
          expect(b.blocked).toEqual([...b.blocked].sort((x, y) => x - y));
        }
      });

      it(`시드 300개 모두 기준을 채운다: 막힌 칸 ${cfg.minBlocked}~${cfg.maxBlocked}개, 함정 지수 ${cfg.maxTrap} 이하`, () => {
        for (const b of list) {
          expect(b.blocked.length).toBeGreaterThanOrEqual(cfg.minBlocked);
          expect(b.blocked.length).toBeLessThanOrEqual(cfg.maxBlocked);
          expect(b.trap).toBeGreaterThanOrEqual(0);
          expect(b.trap).toBeLessThanOrEqual(cfg.maxTrap);
          expect(b.retries).toBeLessThan(cfg.maxTries);
        }
      });
    });
  }

  it("난이도가 오를수록 이을 칸이 많고 함정 지수 평균이 낮다", () => {
    const avg = (d: Difficulty, f: (b: OneStrokeBoard) => number) =>
      boards(d, 100).reduce((s, b) => s + f(b), 0) / 100;
    const cells = DIFFICULTIES.map((d) => avg(d, openCount));
    const trap = DIFFICULTIES.map((d) => avg(d, (b) => b.trap));
    expect(cells[0]!).toBeLessThan(cells[1]!);
    expect(cells[1]!).toBeLessThan(cells[2]!);
    expect(trap[0]!).toBeGreaterThan(trap[1]!);
    expect(trap[1]!).toBeGreaterThan(trap[2]!);
  });

  it("다시 만들 횟수를 넘기면 그중 기준에 가장 가까운 판이고, 그 판도 풀 수 있다", () => {
    // 5×5에서 함정 지수 0 이하·막힌 칸 3~6은 드물다 → 2번 만들고 가장 가까운 판
    const cfg = { ...CONFIGS.normal, maxTrap: -1, maxTries: 2 };
    const b = rules.board(createRng(5), cfg);
    expect(b.retries).toBeLessThan(2);
    expect(isComplete(b, b.path)).toBe(true);
  });
});

describe("한붓그리기 진행·채점", () => {
  const board = rules.board(createRng(42), CONFIGS.normal);

  it("완성 줄을 받으면 그 시각에 끝나고, 뒤 수는 무시한다", () => {
    let p = rules.start();
    p = rules.move(board, p, { path: board.path.slice(0, -1) }, 500);
    expect(p).toEqual({ path: [], doneAt: null });
    expect(rules.done(board, p)).toBe(false);
    p = rules.move(board, p, { path: board.path }, 12_345);
    expect(p).toEqual({ path: board.path, doneAt: 12_345 });
    expect(rules.done(board, p)).toBe(true);
    expect(rules.move(board, p, { path: board.path }, 20_000)).toBe(p);
    // 1/100초 아래는 버린다
    expect(rules.result(board, p)).toEqual({ value: 12_340 });
  });

  it("모양이 틀린 수는 무시한다", () => {
    const p = rules.start();
    for (const m of [null, 1, "x", {}, { path: "0" }, { path: [board.start] }]) {
      expect(rules.move(board, p, m, 100)).toBe(p);
    }
  });

  it("못 하면 탈락(공동 꼴찌, 0점)", () => {
    expect(rules.result(board, rules.start())).toEqual({ value: 0, eliminated: true });
  });

  it("1명·2명도 같은 판으로 시작한다 (판은 인원과 상관없다)", () => {
    const one = rules.board(createRng(9), CONFIGS.hard);
    expect(one).toEqual(rules.board(createRng(9), CONFIGS.hard));
    expect(rules.start()).toEqual({ path: [], doneAt: null });
  });
});
