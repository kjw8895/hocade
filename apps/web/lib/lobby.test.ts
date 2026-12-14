import { games, texts } from "@hocade/games";
import { type GameRegistry, RANDOM_GAME, gameModes, selectableGames } from "@hocade/shared";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_IDS,
  GAME_OPTION_IDS,
  SELECTABLE_GAMES,
  badSettingsReason,
  capacityOptions,
  gameIconSrc,
  gameIntro,
  gameName,
  gameT,
  touchLabels,
  isDifficultyFixed,
  isRegisteredGame,
  withExcludedToggle,
  withRoundCount,
  withRoundGame,
} from "./lobby";

/** 방에 나오는 등록 게임 (modes에 "room"). 내린 게임은 빠진다 (아래 retired로 확인) */
const ROOM_IDS = Object.entries(games)
  .filter(([, g]) => gameModes(g.manifest).includes("room"))
  .map(([id]) => id);

const SETTINGS = {
  capacity: 12,
  rounds: ["random", "gugudan", "random"],
  difficulty: "normal",
  excluded: [] as string[],
};

/** 등록된 게임에 오늘의 도전 전용 게임과 내린 게임을 하나씩 더한 목록 (지금 등록된 게임은 모두 방에 나온다) */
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

describe("로비 설정 계산", () => {
  it("정원은 2~12, 현재 인원보다 작은 값은 고를 수 없다", () => {
    const options = capacityOptions(4);
    expect(options.map((o) => o.value)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(options.filter((o) => o.disabled).map((o) => o.value)).toEqual([2, 3]);
  });

  it("라운드 수를 늘리면 무작위로 채우고, 줄이면 뒤에서 자른다", () => {
    expect(withRoundCount(SETTINGS, 5).rounds).toEqual([
      "random",
      "gugudan",
      "random",
      "random",
      "random",
    ]);
    expect(withRoundCount(SETTINGS, 2).rounds).toEqual(["random", "gugudan"]);
  });

  it("라운드 게임은 그 라운드만 바꾸고 원래 설정은 그대로 둔다", () => {
    const next = withRoundGame(SETTINGS, 0, "left-right");
    expect(next.rounds).toEqual(["left-right", "gugudan", "random"]);
    expect(SETTINGS.rounds[0]).toBe("random");
  });

  it("선택지: 무작위 + 등록된 게임, 난이도는 게임들이 가진 값", () => {
    // 첫 줄은 무작위, 그 뒤는 방에 나오는 게임을 등록 순서 그대로 (게임이 늘어도 이 테스트는 고치지 않는다)
    expect(GAME_OPTION_IDS).toEqual(["random", ...ROOM_IDS]);
    expect(GAME_OPTION_IDS.length).toBeGreaterThan(1);
    // 방 난이도는 normal·hard뿐이다 (인내의 계단은 normal만, "쉬움"을 가진 게임은 없다).
    // 블록 굴리기·도형 맞추기의 very-hard는 오늘의 도전 전용이라 선택지에 없다 (SPEC Q130)
    expect(games["block-roll"].manifest.difficulties).toContain("very-hard");
    expect(DIFFICULTY_IDS).toEqual(["normal", "hard"]);
    expect(gameName("patience-stairs", "ko")).toBe(texts["patience-stairs"].ko.name);
    expect(gameName("gugudan", "ko")).toBe(texts.gugudan.ko.name);
  });
});

describe("방에 나오지 않는 게임은 선택지에서 빠진다 (SPEC M10-49)", () => {
  it("등록된 게임 중 modes에 room이 있는 게임만 방에 나온다", () => {
    expect(Object.keys(SELECTABLE_GAMES)).toEqual(ROOM_IDS);
  });

  it("오늘의 도전 전용 게임과 내린 게임은 선택지에 없다 (무작위는 남는다)", () => {
    const ids = [RANDOM_GAME, ...Object.keys(selectableGames(withOthers))];
    expect(ids).not.toContain("daily-only");
    expect(ids).not.toContain("retired");
    expect(ids).toEqual([RANDOM_GAME, ...ROOM_IDS]);
  });
});

describe("난이도 고정 표시 (SPEC Q3)", () => {
  it("방 난이도가 하나뿐인 게임만 고정이다", () => {
    // 인내의 계단은 difficulties: ["normal"] 하나, 구구단은 normal·hard 둘
    expect(isDifficultyFixed("patience-stairs")).toBe(true);
    expect(isDifficultyFixed("gugudan")).toBe(false);
    // 블록 굴리기는 normal·hard·very-hard지만 방에서 고를 수 있는 것은 둘이라 고정이 아니다
    expect(isDifficultyFixed("block-roll")).toBe(false);
  });

  it("무작위·미등록 라운드는 고정이 아니다 (어느 게임이 나올지 라운드 시작 때 정해진다)", () => {
    expect(isDifficultyFixed("random")).toBe(false);
    expect(isDifficultyFixed("없는-게임")).toBe(false);
  });
});

describe("로비 게임 아이콘 (SPEC M5-57)", () => {
  it("무작위와 등록된 게임마다 public/games/icons/<id>.svg가 있다", () => {
    for (const id of [RANDOM_GAME, ...Object.keys(games)]) {
      const src = gameIconSrc(id);
      expect(src).toBe(`/games/icons/${id}.svg`);
      expect(existsSync(fileURLToPath(new URL(`../public${src}`, import.meta.url))), src).toBe(
        true,
      );
    }
  });

  it("미등록 id(지워진 게임이 저장된 설정에 남은 경우)는 무작위 그림", () => {
    expect(isRegisteredGame("없는-게임")).toBe(false);
    expect(isRegisteredGame(RANDOM_GAME)).toBe(false);
    expect(isRegisteredGame("gugudan")).toBe(true);
    expect(gameIconSrc("없는-게임")).toBe("/games/icons/random.svg");
  });
});

describe("설정 거부 사유", () => {
  it("정원이 지금 인원보다 작으면 정원", () => {
    expect(badSettingsReason({ ...SETTINGS, capacity: 3 }, 5)).toBe("capacity");
  });

  it("고를 수 없는 게임이 들어 있으면 라운드 게임", () => {
    expect(badSettingsReason({ ...SETTINGS, rounds: ["random", "없는-게임"] }, 2)).toBe("rounds");
  });

  it("고를 수 없는 난이도면 난이도", () => {
    expect(badSettingsReason({ ...SETTINGS, difficulty: "nightmare" }, 2)).toBe("difficulty");
    // 게임이 가진 난이도여도 방 난이도가 아니면 거부 (서버 settingsAllowed와 같음, SPEC Q130)
    expect(badSettingsReason({ ...SETTINGS, difficulty: "very-hard" }, 2)).toBe("difficulty");
  });

  it("정원 → 라운드 게임 → 난이도 순서로 가린다", () => {
    const bad = { capacity: 2, rounds: ["없는-게임"], difficulty: "nightmare", excluded: [] };
    expect(badSettingsReason(bad, 5)).toBe("capacity");
    expect(badSettingsReason({ ...bad, capacity: 12 }, 5)).toBe("rounds");
  });

  it("고를 수 없는 게임이나 같은 게임을 두 번 뺐으면 뺀 게임 (M5-74)", () => {
    expect(badSettingsReason({ ...SETTINGS, excluded: ["없는-게임"] }, 2)).toBe("excluded");
    expect(badSettingsReason({ ...SETTINGS, excluded: ["random"] }, 2)).toBe("excluded");
    expect(badSettingsReason({ ...SETTINGS, excluded: ["maze", "maze"] }, 2)).toBe("excluded");
    // 다 빼도 설정으로는 받는다 (시작 버튼이 막는다)
    expect(
      badSettingsReason({ ...SETTINGS, excluded: Object.keys(SELECTABLE_GAMES) }, 2),
    ).toBeNull();
  });

  it("모두 맞으면 null (서버가 더 아는 경우)", () => {
    expect(badSettingsReason(SETTINGS, 2)).toBeNull();
  });
});

describe("withExcludedToggle (무작위에서 뺄 게임, M5-74)", () => {
  it("없으면 넣고 있으면 빼며, 고를 수 있는 게임 순서로 정렬한다", () => {
    const ids = Object.keys(SELECTABLE_GAMES);
    const [first, second] = [ids[0]!, ids[1]!];
    const a = withExcludedToggle(SETTINGS, second);
    const b = withExcludedToggle(a, first);
    expect(b.excluded).toEqual([first, second]);
    expect(withExcludedToggle(b, second).excluded).toEqual([first]);
    // 나머지 설정은 그대로
    expect(b.rounds).toEqual(SETTINGS.rounds);
  });
});

describe("touchLabels (터치 버튼 이름, M5-23)", () => {
  it("게임 문구의 touch.<액션>을 언어별로 꺼낸다", () => {
    expect(touchLabels("patience-stairs", "ko")).toEqual({ action1: "점프" });
    expect(touchLabels("patience-stairs", "en")).toEqual({ action1: "Jump" });
  });
  it("터치 버튼이 없는 게임·미등록 id는 빈 값", () => {
    expect(touchLabels("gugudan", "ko")).toEqual({});
    expect(touchLabels("no-such-game", "ko")).toEqual({});
  });
});

describe("gameT (씬 문구)", () => {
  it("그 언어의 게임 i18n을 쓰고, 없는 키·모르는 게임은 키 그대로", () => {
    expect(gameT("ten-seconds", "ko")("oneTry")).toBe("기회는 한 번");
    expect(gameT("ten-seconds", "ko")("no-such-key")).toBe("no-such-key");
    expect(gameT("no-such-game", "ko")("oneTry")).toBe("oneTry");
  });

  it("영어는 영어 문구를 쓴다 (M6-2)", () => {
    expect(gameT("ten-seconds", "en")("oneTry")).toBe(texts["ten-seconds"].en.oneTry);
    expect(gameName("ten-seconds", "en")).toBe(texts["ten-seconds"].en.name);
    expect(gameName("ten-seconds", "en")).not.toBe(gameName("ten-seconds", "ko"));
  });

  it("{자리}는 vars로 채운다 (씬 계약 t(key, vars?))", () => {
    expect(gameT("flags", "ko")("submit", { picked: 2, total: 5 })).toBe("제출 (2/5)");
    expect(gameT("flags", "en")("submit", { picked: 2, total: 5 })).toBe("Submit (2/5)");
    // 넘기지 않은 자리는 그대로 둔다 (빈칸이 되면 무슨 글인지 알 수 없다)
    expect(gameT("flags", "ko")("submit", { picked: 2 })).toBe("제출 (2/{total})");
  });
});

describe("gameIntro (라운드 설명, M10-26)", () => {
  it("note.<난이도>가 있으면 그 난이도에만 붙는다", () => {
    // 지금 note를 쓰는 게임이 없어(10초세기 탈락 안내 삭제, M5-92) 구구단 문구에 잠깐 넣어 본다
    const ko = texts.gugudan.ko as Record<string, string>;
    ko["note.hard"] = "어려움 안내";
    try {
      expect(gameIntro("gugudan", "ko", "hard")).toEqual({
        howTo: texts.gugudan.ko.howTo,
        note: "어려움 안내",
      });
      expect(gameIntro("gugudan", "ko", "normal")).toEqual({ howTo: texts.gugudan.ko.howTo });
    } finally {
      delete ko["note.hard"];
    }
  });

  it("note가 없는 게임에는 붙지 않는다. 10초세기도 탈락 안내가 없다 (M5-92)", () => {
    expect(gameIntro("ten-seconds", "ko", "hard")).toEqual({
      howTo: texts["ten-seconds"].ko.howTo,
    });
    expect(gameIntro("ten-seconds", "ko", "normal")).toEqual({
      howTo: texts["ten-seconds"].ko.howTo,
    });
    expect(gameIntro("gugudan", "ko", "hard")).toEqual({ howTo: texts.gugudan.ko.howTo });
    expect(gameIntro("random", "ko", "hard")).toBeNull();
  });

  it("한붓그리기는 매우 어려움에만 끝 칸 안내가 붙는다 (M5-99)", () => {
    expect(gameIntro("one-stroke", "ko", "very-hard")?.note).toBe("고리 칸에서 끝내기");
    expect(gameIntro("one-stroke", "en", "very-hard")?.note).toBe("End on the ring");
    expect(gameIntro("one-stroke", "ko", "normal")?.note).toBeUndefined();
    expect(gameIntro("one-stroke", "ko", "hard")?.note).toBeUndefined();
    // 모든 난이도에 보이는 조작 안내에는 끝 칸 말이 없다
    expect(texts["one-stroke"].ko.howTo).not.toContain("고리");
  });
});
