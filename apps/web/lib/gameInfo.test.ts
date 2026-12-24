// M6-4: 소개 페이지에 싣는 게임과 그 정보
import { games } from "@hocade/games";
import { type GameRegistry, gameModes, selectableGames } from "@hocade/shared";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  gameFacts,
  gameShotSrc,
  gameThumbSrc,
  manifestOf,
  publicGameIds,
  similarGames,
} from "./gameInfo";
import { LOCALES } from "./i18n/locale";
import sizes from "../public/games/sizes.json";

/** 방에 나오는 등록 게임 (modes에 "room"). 내린 게임은 빠진다 (아래 retired로 확인) */
const ROOM_IDS = Object.entries(games)
  .filter(([, g]) => gameModes(g.manifest).includes("room"))
  .map(([id]) => id);

/** 등록된 게임에 오늘의 도전 전용 게임과 내린 게임을 하나씩 더한 목록 */
const withOthers: GameRegistry = {
  ...games,
  "daily-only": {
    ...games.gugudan,
    manifest: { ...games.gugudan.manifest, id: "daily-only", modes: ["daily"] },
  },
  retired: {
    ...games.gugudan,
    manifest: { ...games.gugudan.manifest, id: "retired", modes: [] },
  },
};

describe("publicGameIds", () => {
  it("방 경기에 나오는 게임이 등록 순서대로 실린다", () => {
    expect(publicGameIds()).toEqual(ROOM_IDS);
  });

  it("오늘의 도전 전용 게임과 내린 게임은 소개 페이지에 싣지 않는다 (SPEC M10-49)", () => {
    expect(Object.keys(selectableGames(withOthers))).toEqual(ROOM_IDS);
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

describe("similarGames (M10-52)", () => {
  /** 소개 페이지 게임 중 그 형태인 것 (등록 순서) */
  const ofKind = (kind: string) => publicGameIds().filter((id) => manifestOf(id)!.kind === kind);

  it("같은 형태의 소개 페이지 게임만, 자기는 빼고 3개", () => {
    for (const id of publicGameIds()) {
      const list = similarGames(id);
      const kind = manifestOf(id)!.kind;
      expect({ id, self: list.includes(id) }).toEqual({ id, self: false });
      expect({ id, kinds: list.map((g) => manifestOf(g)!.kind) }).toEqual({
        id,
        kinds: list.map(() => kind),
      });
      expect({ id, n: list.length }).toEqual({ id, n: Math.min(3, ofKind(kind).length - 1) });
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it("등록 순서로 자기 다음부터, 끝이면 처음으로 돌아간다", () => {
    const lane = ofKind("lane");
    expect(lane.length).toBeGreaterThanOrEqual(4);
    expect(similarGames(lane[0]!)).toEqual(lane.slice(1, 4));
    const last = lane[lane.length - 1]!;
    expect(similarGames(last)).toEqual(lane.slice(0, 3));
  });

  it("소개 페이지가 없는 게임이나 모르는 id면 빈 목록", () => {
    expect(similarGames("없는-게임")).toEqual([]);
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
