// M6-4: 소개 페이지에 싣는 게임과 그 정보
import { games } from "@hocade/games";
import { selectableGames } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { SHOW_HIDDEN_GAMES, gameFacts, manifestOf, publicGameIds } from "./gameInfo";

describe("publicGameIds", () => {
  // 단위 테스트는 플래그를 켜지 않은 환경(기본 "보임")에서 돈다 — 배포 빌드만 false다
  it("플래그가 켜져 있으면 등록된 게임이 모두 실린다 (숨긴 여의봉 포함)", () => {
    expect(SHOW_HIDDEN_GAMES).toBe(true);
    expect(publicGameIds()).toEqual(Object.keys(games));
    expect(publicGameIds()).toContain("poke-out");
  });

  it("플래그를 끄면 숨긴 게임이 빠진다 (배포 빌드, M5-28)", () => {
    const ids = Object.keys(selectableGames(games, false));
    expect(ids).not.toContain("poke-out");
    expect(ids).toEqual(Object.keys(games).filter((id) => id !== "poke-out"));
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
