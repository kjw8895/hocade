// 최종 결과 시상대 나누기 (SPEC M10-31)
import type { RankEntry } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { splitPodium } from "./podium";

const entries = (ranks: number[]): RankEntry[] =>
  ranks.map((rank, i) => ({ playerId: `p${i}`, rank, value: 100 - i }));

const view = (ranks: number[]) => {
  const { podium, rest } = splitPodium(entries(ranks));
  return {
    podium: podium.map((s) => [s.entry.playerId, s.order, s.step, s.crowned]),
    rest: rest.map((e) => [e.playerId, e.rank]),
  };
};

describe("splitPodium", () => {
  it("앞 3명은 시상대(보이는 자리 2등·1등·3등), 4등부터 목록", () => {
    expect(view([1, 2, 3, 4, 5, 6])).toEqual({
      podium: [
        ["p0", 1, "gold", true],
        ["p1", 0, "silver", false],
        ["p2", 2, "bronze", false],
      ],
      rest: [
        ["p3", 4],
        ["p4", 5],
        ["p5", 6],
      ],
    });
  });

  it("공동 1등 둘이면 둘 다 금색 받침에 왕관, 다음은 3등 받침", () => {
    expect(view([1, 1, 3, 4]).podium).toEqual([
      ["p0", 1, "gold", true],
      ["p1", 0, "gold", true],
      ["p2", 2, "bronze", false],
    ]);
  });

  it("공동 3등이 넷째까지 이어지면 넷째는 목록에서 3등", () => {
    const v = view([1, 2, 3, 3, 5]);
    expect(v.podium.map((s) => s[0])).toEqual(["p0", "p1", "p2"]);
    expect(v.rest).toEqual([
      ["p3", 3],
      ["p4", 5],
    ]);
  });

  it("2명이면 두 칸(왼쪽 2등, 오른쪽 1등), 목록은 비어 있다", () => {
    expect(view([1, 2])).toEqual({
      podium: [
        ["p0", 1, "gold", true],
        ["p1", 0, "silver", false],
      ],
      rest: [],
    });
  });

  it("1명이면 한 칸, 빈 순위표면 둘 다 비어 있다", () => {
    expect(view([1]).podium).toEqual([["p0", 0, "gold", true]]);
    expect(view([])).toEqual({ podium: [], rest: [] });
  });
});
