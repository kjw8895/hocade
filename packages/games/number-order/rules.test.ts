import { createRng } from "@hocade/shared";
import { checkBoardContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, type NumberOrderPlay, rules, slotOf, tileNumber } from "./rules";

const cfg = CONFIGS.normal;
const board = rules.board(createRng(1), cfg);
const SLOTS = Array.from({ length: cfg.tiles }, (_, i) => i);
const numbers = (play: NumberOrderPlay) => SLOTS.map((i) => tileNumber(board, play, i));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const sorted = (list: number[]) => [...list].sort((a, b) => a - b);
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
    expect(sorted(numbers(rules.start()))).toEqual(range(1, 20));
    expect(board.layouts).toHaveLength(cfg.sets);
    for (const layout of board.layouts) expect(sorted(layout)).toEqual(range(1, 20));
  });
});

describe("number-order 누르기 (docs/GAMES.md 예시)", () => {
  it("맞히면 +1이고 다음 숫자가 커진다. 그 자리는 21~40 중 하나가 되고 다른 자리는 그대로", () => {
    const one = slotOf(board, 1);
    const p1 = rules.move(board, rules.start(), one, 0, cfg);
    expect(p1).toEqual({ next: 2, correct: 1, wrong: 0 });
    expect(range(21, 40)).toContain(tileNumber(board, p1, one));
    for (const i of SLOTS.filter((i) => i !== one)) {
      expect(tileNumber(board, p1, i)).toBe(tileNumber(board, rules.start(), i));
    }
  });

  it("1~20을 맞히는 동안 나온 수는 21~40이 한 번씩이고, 차례대로(21, 22, …) 나오지 않는다", () => {
    const came = range(1, 20).map((n) => tileNumber(board, hitTimes(n), slotOf(board, n)));
    expect(sorted(came)).toEqual(range(21, 40));
    expect(came).not.toEqual(range(21, 40));
  });

  it("1을 눌렀을 때 나오는 수는 시드마다 다르다 (21로 고정이 아니다)", () => {
    const first = range(1, 200).map((seed) => {
      const b = rules.board(createRng(seed), cfg);
      const slot = slotOf(b, 1);
      return tileNumber(b, rules.move(b, rules.start(), slot, 0, cfg), slot);
    });
    expect(sorted([...new Set(first)])).toEqual(range(21, 40));
  });

  it("다음에 누를 숫자는 늘 판에 있고, 판의 숫자 20개는 서로 다르다 (미리 섞은 묶음을 다 쓴 뒤에도)", () => {
    for (const seed of [1, 2, 3]) {
      const b = rules.board(createRng(seed), cfg);
      let p = rules.start();
      for (let k = 0; k < cfg.tiles * (cfg.sets + 2); k++) {
        const now = SLOTS.map((i) => tileNumber(b, p, i));
        expect(now[slotOf(b, p.next)]).toBe(p.next);
        expect(new Set(now).size).toBe(cfg.tiles);
        p = rules.move(b, p, slotOf(b, p.next), 0, cfg);
        expect(p.next).toBe(k + 2);
      }
    }
  });

  it("묶음을 다 맞히면 판은 다음 20개, 중간이면 남은 수와 다음 묶음의 수가 섞여 있다", () => {
    expect(sorted(numbers(hitTimes(20)))).toEqual(range(21, 40));
    expect(sorted(numbers(hitTimes(40)))).toEqual(range(41, 60));
    const mid = sorted(numbers(hitTimes(7)));
    expect(mid.slice(0, 13)).toEqual(range(8, 20));
    for (const n of mid.slice(13)) expect(range(21, 40)).toContain(n);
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
