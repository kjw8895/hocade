// M6-4: 소개 페이지에 싣는 게임과 그 정보
import { games } from "@hocade/games";
import { describe, expect, it } from "vitest";
import { gameFacts, manifestOf, publicGameIds, visibleIds } from "./gameInfo";

describe("visibleIds", () => {
  it("숨긴 게임만 빼고 등록 순서를 그대로 쓴다", () => {
    expect(visibleIds({ a: "stable", b: "hidden", c: "beta" })).toEqual(["a", "c"]);
  });

  it("전부 숨기면 빈 목록", () => {
    expect(visibleIds({ a: "hidden" })).toEqual([]);
  });
});

describe("publicGameIds", () => {
  it("지금은 숨긴 게임이 없어 등록된 게임이 모두 실린다", () => {
    expect(publicGameIds()).toEqual(Object.keys(games));
    expect(publicGameIds().length).toBeGreaterThan(0);
  });
});

describe("gameFacts", () => {
  it("매니페스트 값을 그대로 쓰고 1인 가능 여부를 함께 낸다", () => {
    expect(gameFacts(games.gugudan.manifest)).toEqual({
      players: { min: 1, max: 12 },
      durationSec: 20,
      difficulties: ["normal", "hard"],
      kind: "parallel",
      solo: true,
    });
  });

  it("난이도가 하나뿐인 게임도 그대로 돌려준다 (화면이 '없음'으로 보여 준다)", () => {
    expect(gameFacts(games["poke-out"].manifest).difficulties).toEqual(["normal"]);
    expect(gameFacts(games["poke-out"].manifest).kind).toBe("realtime");
  });
});

describe("manifestOf", () => {
  it("모르는 id면 null", () => {
    expect(manifestOf("없는-게임")).toBeNull();
    expect(manifestOf("gugudan")?.id).toBe("gugudan");
  });
});
