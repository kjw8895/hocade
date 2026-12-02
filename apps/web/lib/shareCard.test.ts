// M3-7: 공유 카드의 계산 부분. 그리기(Canvas)는 DOM이 필요해 E2E가 맡는다.
import type { RankEntry, RoomView } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { buildShareCard, rankingRows, shareText, type ShareRow } from "./shareCard";

const VIEW: RoomView = {
  code: "K7QM",
  phase: "final",
  endsAt: null,
  hostId: "g_a",
  players: [
    { id: "g_a", nickname: "앨리스", index: 0, connected: true },
    { id: "g_b", nickname: "밥", index: 1, connected: true },
    { id: "g_c", nickname: "차은", index: 2, connected: true },
  ],
  settings: {
    capacity: 12,
    rounds: ["gugudan", "gugudan", "gugudan"],
    difficulty: "normal",
    excluded: [],
  },
};

const rank = (playerId: string, r: number, value: number): RankEntry => ({
  playerId,
  rank: r,
  value,
});
const points = (v: number) => `${v}점`;
const rows = (ranking: RankEntry[]) => rankingRows(VIEW, ranking, points, "나간 사람");
const card = (list: ShareRow[], rounds = 3) =>
  buildShareCard({
    title: "최종 순위",
    subtitle: `${rounds}라운드`,
    rows: list,
    code: VIEW.code,
    origin: "https://hocade.example",
  });

describe("rankingRows", () => {
  it("순위를 받은 순서대로 줄로 만들고 자리 색을 붙인다", () => {
    expect(rows([rank("g_a", 1, 9), rank("g_b", 2, 6), rank("g_c", 3, 3)])).toEqual([
      { rank: 1, nickname: "앨리스", value: "9점", color: "#ff5a5f" },
      { rank: 2, nickname: "밥", value: "6점", color: "#3d8bff" },
      { rank: 3, nickname: "차은", value: "3점", color: "#ffc93c" },
    ]);
  });

  it("동점이면 같은 등수가 그대로 나온다 (Q45)", () => {
    expect(
      rows([rank("g_a", 1, 5), rank("g_b", 1, 5), rank("g_c", 3, 1)]).map((r) => r.rank),
    ).toEqual([1, 1, 3]);
  });

  it("중간에 나가 방에 없는 사람도 순위표에 있으면 넣는다", () => {
    expect(rows([rank("g_a", 1, 9), rank("g_gone", 2, 2)])[1]).toMatchObject({
      nickname: "나간 사람",
      rank: 2,
    });
  });

  it("순위표가 비어 있으면 줄도 없다", () => {
    expect(rows([])).toEqual([]);
  });
});

describe("buildShareCard", () => {
  it("제목·부제·방 링크", () => {
    const c = card(rows([rank("g_a", 1, 9)]), 2);
    expect(c.title).toBe("최종 순위");
    expect(c.subtitle).toBe("2라운드");
    expect(c.code).toBe("K7QM");
    expect(c.link).toBe("https://hocade.example/K7QM");
  });

  it("줄은 넘긴 그대로 둔다 (1인 경기는 게임 이름이 들어온다)", () => {
    const solo: ShareRow[] = [{ rank: 1, nickname: "구구단", value: "12점", color: "#ff5a5f" }];
    expect(card(solo, 1).rows).toEqual(solo);
  });
});

describe("shareText", () => {
  it("머리줄 + 순위 + 방 링크", () => {
    expect(shareText(card(rows([rank("g_a", 1, 9), rank("g_b", 2, 6)])))).toBe(
      [
        "hocade 최종 순위 (3라운드)",
        "1. 앨리스 9점",
        "2. 밥 6점",
        "https://hocade.example/K7QM",
      ].join("\n"),
    );
  });

  it("마지막 줄은 늘 링크다 (받는 사람이 바로 들어올 수 있게)", () => {
    const c = card(rows([rank("g_a", 1, 0)]));
    expect(shareText(c).split("\n").at(-1)).toBe(c.link);
  });
});
