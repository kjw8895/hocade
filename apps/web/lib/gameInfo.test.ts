// M6-4: 소개 페이지에 싣는 게임과 그 정보
import { games } from "@hocade/games";
import { type GameRegistry, selectableGames } from "@hocade/shared";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  SHOW_HIDDEN_GAMES,
  gameFacts,
  gameShotSrc,
  gameThumbSrc,
  manifestOf,
  publicGameIds,
} from "./gameInfo";
import { LOCALES } from "./i18n/locale";
import sizes from "../public/games/sizes.json";

/** 등록된 게임에 숨긴 게임 하나를 더한 목록 (지금 등록된 게임 중에는 숨긴 게임이 없다) */
const withHidden: GameRegistry = {
  ...games,
  "hidden-game": {
    ...games.gugudan,
    manifest: { ...games.gugudan.manifest, id: "hidden-game", status: "hidden" },
  },
};

describe("publicGameIds", () => {
  // 단위 테스트는 플래그를 켜지 않은 환경(기본 "보임")에서 돈다 — 배포 빌드만 false다
  it("플래그가 켜져 있으면 등록된 게임이 모두 실린다", () => {
    expect(SHOW_HIDDEN_GAMES).toBe(true);
    expect(publicGameIds()).toEqual(Object.keys(games));
  });

  it("숨긴 게임은 플래그를 켜면 실리고, 끄면 빠진다 (배포 빌드, M5-28)", () => {
    expect(Object.keys(selectableGames(withHidden, true))).toContain("hidden-game");
    expect(Object.keys(selectableGames(withHidden, false))).toEqual(Object.keys(games));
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
    expect(gameFacts(games["patience-stairs"].manifest).difficulties).toEqual(["normal"]);
    expect(gameFacts(games["patience-stairs"].manifest).kind).toBe("lane");
  });

  it("난이도는 방에서 고를 수 있는 것만 싣는다 (매우 어려움은 오늘의 도전 전용, SPEC Q130)", () => {
    expect(games["block-roll"].manifest.difficulties).toContain("very-hard");
    expect(gameFacts(games["block-roll"].manifest).difficulties).toEqual(["normal", "hard"]);
    expect(gameFacts(games["shape-fit"].manifest).difficulties).toEqual(["normal", "hard"]);
  });
});

describe("manifestOf", () => {
  it("모르는 id면 null", () => {
    expect(manifestOf("없는-게임")).toBeNull();
    expect(manifestOf("gugudan")?.id).toBe("gugudan");
  });
});

describe("gameShotSrc (M10-39)", () => {
  it("기본 언어는 처음 주소 그대로, 다른 언어는 언어 폴더", () => {
    expect(gameShotSrc("color-trap", "ko")).toBe("/games/color-trap.png");
    expect(gameShotSrc("color-trap", "en")).toBe("/games/en/color-trap.png");
  });

  it("소개 페이지에 싣는 게임마다 언어별 그림과 크기가 있다", () => {
    const missing: string[] = [];
    for (const lang of LOCALES) {
      for (const id of publicGameIds()) {
        const file = fileURLToPath(new URL(`../public${gameShotSrc(id, lang)}`, import.meta.url));
        if (!existsSync(file)) missing.push(`${lang}:${id}`);
      }
    }
    expect(missing).toEqual([]);
    expect(Object.keys(sizes).sort()).toEqual([...publicGameIds()].sort());
  });
});

describe("gameThumbSrc (M10-40)", () => {
  it("소개 그림과 같은 언어 폴더 안의 small 폴더", () => {
    expect(gameThumbSrc("color-trap", "ko")).toBe("/games/small/color-trap.webp");
    expect(gameThumbSrc("color-trap", "en")).toBe("/games/en/small/color-trap.webp");
  });

  it("홈에 흐르는 게임마다 언어별 작은 그림이 있다", () => {
    const missing: string[] = [];
    for (const lang of LOCALES) {
      for (const id of publicGameIds()) {
        const file = fileURLToPath(new URL(`../public${gameThumbSrc(id, lang)}`, import.meta.url));
        if (!existsSync(file)) missing.push(`${lang}:${id}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
