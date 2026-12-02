import type { RankEntry } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { flipIntervalMs, revealOrder, seatRows, winnerOf } from "./reveal";

const unique = (playerId: string, n: number, rank: number): RankEntry => ({
  playerId,
  rank,
  value: n,
});
const taken = (playerId: string, n: number, rank: number): RankEntry => ({
  playerId,
  rank,
  value: n,
  record: n,
  eliminated: true,
});
const none = (playerId: string, rank: number): RankEntry => ({
  playerId,
  rank,
  value: 0,
  eliminated: true,
});

// 6명: d 혼자 5(1등), a 혼자 1(2등), b·c·e 3 겹침, f 고르지 않음
const RANKING = [
  unique("d", 5, 1),
  unique("a", 1, 2),
  taken("b", 3, 6),
  taken("c", 3, 6),
  taken("e", 3, 6),
  none("f", 6),
];

describe("눈치 숫자 공개 순서 (docs/GAMES.md 진행 4)", () => {
  it("고르지 않은 사람 → 작은 숫자 → 큰 숫자", () => {
    const picks = revealOrder(RANKING, 1).map((c) => c.pick);
    expect(picks).toEqual([null, 1, 3, 3, 3, 5]);
  });

  it("같은 시드면 같은 순서, 받은 줄 순서와 상관없다", () => {
    const a = revealOrder(RANKING, 7);
    expect(revealOrder([...RANKING].reverse(), 7)).toEqual(a);
  });

  it("같은 숫자끼리는 시드로 섞는다 (시드에 따라 순서가 달라진다)", () => {
    const orders = new Set(
      Array.from({ length: 20 }, (_, s) =>
        revealOrder(RANKING, s)
          .filter((c) => c.pick === 3)
          .map((c) => c.playerId)
          .join(""),
      ),
    );
    expect(orders.size).toBeGreaterThan(1);
  });

  it("도장: 두 번째 카드가 열릴 때 앞 카드와 함께, 세 번째는 열리면서. 겹치지 않은 카드·고르지 않음은 없음", () => {
    const cards = revealOrder(RANKING, 1);
    // 순서 [없음, 1, 3, 3, 3, 5] → 3의 첫 카드(2)와 둘째(3)는 3단계에, 셋째(4)는 4단계에 찍힌다
    expect(cards.map((c) => c.stampAt)).toEqual([null, null, 3, 3, 4, null]);
  });
});

describe("1등", () => {
  it("rank 1이고 탈락이 아닌 사람", () => {
    expect(winnerOf(RANKING)?.playerId).toBe("d");
  });

  it("모두 겹치면 1등이 없다", () => {
    expect(winnerOf([taken("a", 2, 3), taken("b", 2, 3), none("c", 3)])).toBeNull();
  });

  it("혼자면 고르지 않았어도 1등", () => {
    expect(winnerOf([none("me", 1)])?.playerId).toBe("me");
    expect(winnerOf([unique("me", 3, 1)])?.playerId).toBe("me");
  });
});

describe("2명 (경기 중 한 명이 빠진 경우, SPEC Q19)", () => {
  it("겹치면 두 번째 카드가 열릴 때 둘 다 도장, 1등 없음", () => {
    const both = [taken("a", 3, 2), taken("b", 3, 2)];
    expect(revealOrder(both, 1).map((c) => c.stampAt)).toEqual([1, 1]); // 카드 번호(0부터)
    expect(winnerOf(both)).toBeNull();
  });

  it("다르면 작은 숫자부터 열고 도장 없이 큰 숫자가 1등", () => {
    const apart = [unique("b", 3, 1), unique("a", 2, 2)];
    const cards = revealOrder(apart, 1);
    expect(cards.map((c) => [c.playerId, c.stampAt])).toEqual([
      ["a", null],
      ["b", null],
    ]);
    expect(winnerOf(apart)?.playerId).toBe("b");
  });

  it("간격 1.2초, 한 줄에 2명", () => {
    expect(flipIntervalMs(2)).toBe(1_200);
    expect(seatRows(2)).toEqual([2]);
  });
});

describe("간격·자리", () => {
  it("한 명 간격은 min(1.2초, 8초 ÷ 인원)", () => {
    expect([1, 3, 6, 7, 12].map(flipIntervalMs)).toEqual([
      1_200,
      1_200,
      1_200,
      8_000 / 7,
      8_000 / 12,
    ]);
  });

  it("4명까지 한 줄, 5명부터 두 줄(한 줄 최대 6명)", () => {
    expect([1, 3, 4, 5, 6, 7, 11, 12].map(seatRows)).toEqual([
      [1],
      [3],
      [4],
      [3, 2],
      [3, 3],
      [4, 3],
      [6, 5],
      [6, 6],
    ]);
  });
});
