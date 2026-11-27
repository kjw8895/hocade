import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, type NumberOrderPlay, rules, slotOf, tileNumber } from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board(createRng(1), cfg);
const numbers = (play: NumberOrderPlay) => board.start.map((_, i) => tileNumber(board, play, i));
/** 다음 숫자 자리를 n번 차례로 누른다 */
const hitTimes = (n: number, from = rules.start()) => {
  let p = from;
  for (let k = 0; k < n; k++) p = rules.move(board, p, slotOf(board, p.next), 0, cfg);
  return p;
};

describe("number-order 계약", () => {
  it("A형 판형 계약 테스트를 통과한다", () => {
    expect(
      checkBoardContract(manifest, rules, {
        randomMove: (_b, rng) => rng.int(0, cfg.tiles - 1),
        moves: 60,
      }),
    ).toEqual([]);
  });

  it("난이도 없음·20초·점수형 공통 규칙", () => {
    expect(manifest.difficulties).toEqual(["normal"]);
    expect(manifest.durationSec).toBe(20);
    expect(manifest.scoring).toEqual({ metric: "points", order: "desc", tieBreak: "shared" });
  });
});

describe("number-order 판", () => {
  it("같은 시드면 같은 배치, 1~20이 한 번씩", () => {
    expect(rules.board(createRng(1), cfg)).toEqual(board);
    expect(rules.board(createRng(2), cfg)).not.toEqual(board);
    expect([...board.start].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    );
  });
});

describe("number-order 누르기 (docs/GAMES.md 예시)", () => {
  it("1을 누르면 그 자리는 21, 다음 숫자 2. 이어서 2를 누르면 그 자리는 22", () => {
    const one = slotOf(board, 1);
    const p1 = rules.move(board, rules.start(), one, 0, cfg);
    expect(p1).toEqual({ next: 2, correct: 1, wrong: 0 });
    expect(tileNumber(board, p1, one)).toBe(21);
    const two = slotOf(board, 2);
    const p2 = rules.move(board, p1, two, 0, cfg);
    expect(tileNumber(board, p2, two)).toBe(22);
    expect(p2.next).toBe(3);
  });

  it("21번째 숫자(21)는 처음 1이 있던 자리다", () => {
    const p = hitTimes(20);
    expect(p.next).toBe(21);
    expect(slotOf(board, 21)).toBe(slotOf(board, 1));
    expect(tileNumber(board, p, slotOf(board, 1))).toBe(21);
  });

  it("판에는 늘 연속된 숫자 20개: 40번 맞힌 뒤 판은 41~60", () => {
    expect([...numbers(hitTimes(40))].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 41),
    );
    expect([...numbers(hitTimes(7))].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 8),
    );
  });

  it("다른 자리를 누르면 -1이고 다음 숫자·판은 그대로", () => {
    const p1 = hitTimes(3);
    const wrong = (slotOf(board, p1.next) + 1) % 20;
    const p2 = rules.move(board, p1, wrong, 0, cfg);
    expect(p2).toEqual({ next: 4, correct: 3, wrong: 1 });
    expect(numbers(p2)).toEqual(numbers(p1));
  });

  it("범위 밖·정수가 아닌 자리는 무시한다", () => {
    const p = rules.start();
    for (const bad of [-1, 20, 1.5, "3", null, undefined, {}, [1]]) {
      expect(rules.move(board, p, bad, 0, cfg)).toBe(p);
    }
  });

  it("점수 = 맞힌 수 - 틀린 수, 음수가 될 수 있다", () => {
    expect(rules.result(board, { next: 6, correct: 5, wrong: 2 }, cfg)).toEqual({ value: 3 });
    expect(rules.result(board, { next: 1, correct: 0, wrong: 4 }, cfg)).toEqual({ value: -4 });
    expect(rules.result(board, rules.start(), cfg)).toEqual({ value: 0 });
  });
});
