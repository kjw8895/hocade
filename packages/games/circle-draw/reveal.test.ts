import type { RankEntry } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  flipIntervalMs,
  percent,
  REVEAL_LEAD_MS,
  revealOrder,
  seatRows,
  winnersOf,
} from "./reveal";

const ranking: RankEntry[] = [
  { playerId: "a", rank: 1, value: 962 },
  { playerId: "b", rank: 2, value: 914 },
  { playerId: "c", rank: 3, value: 0 },
  { playerId: "d", rank: 3, value: 0 },
  { playerId: "e", rank: 5, value: 0, eliminated: true },
];

describe("circle-draw 공개", () => {
  it("안 그린 사람 → 낮은 점수 → 높은 점수, 같은 시드면 같은 순서 (줄 순서와 상관없이)", () => {
    const order = revealOrder(ranking, 7);
    expect(order.map((c) => c.value)).toEqual([null, 0, 0, 914, 962]);
    expect(order[0]).toEqual({ playerId: "e", value: null });
    expect(revealOrder([...ranking].reverse(), 7)).toEqual(order);
  });

  it("같은 점수끼리는 시드로 섞인다", () => {
    const firsts = new Set(
      Array.from({ length: 20 }, (_, s) => revealOrder(ranking, s)[1]!.playerId),
    );
    expect(firsts).toEqual(new Set(["c", "d"]));
  });

  it("1등은 0%보다 큰 rank 1 (동점이면 여럿), 모두 0%거나 안 그렸으면 없음", () => {
    expect(winnersOf(ranking)).toEqual(["a"]);
    expect(
      winnersOf([
        { playerId: "a", rank: 1, value: 900 },
        { playerId: "b", rank: 1, value: 900 },
      ]),
    ).toEqual(["a", "b"]);
    expect(winnersOf([{ playerId: "a", rank: 1, value: 0 }])).toEqual([]);
    expect(winnersOf([{ playerId: "a", rank: 1, value: 0, eliminated: true }])).toEqual([]);
  });

  it("12명도 공개 시간 안에 다 뒤집는다 (왕관 0.6초 포함)", () => {
    for (const n of [1, 2, 6, 12]) {
      expect(REVEAL_LEAD_MS + n * flipIntervalMs(n) + 600).toBeLessThanOrEqual(
        manifest.revealSec * 1000,
      );
    }
    expect(flipIntervalMs(1)).toBe(700);
    expect(flipIntervalMs(12)).toBeCloseTo(333.3, 1);
  });

  it("자리 줄과 점수 글", () => {
    expect(seatRows(1)).toEqual([1]);
    expect(seatRows(4)).toEqual([4]);
    expect(seatRows(5)).toEqual([3, 2]);
    expect(seatRows(12)).toEqual([6, 6]);
    expect(percent(873)).toBe("87.3");
    expect(percent(0)).toBe("0.0");
  });
});
