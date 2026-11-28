import { games, texts } from "@hocade/games";
import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_IDS,
  GAME_OPTION_IDS,
  badSettingsReason,
  capacityOptions,
  gameName,
  gameT,
  isDifficultyFixed,
  withRoundCount,
  withRoundGame,
} from "./lobby";

const SETTINGS = { capacity: 12, rounds: ["random", "poke-out", "random"], difficulty: "normal" };

describe("로비 설정 계산", () => {
  it("정원은 2~12, 현재 인원보다 작은 값은 고를 수 없다", () => {
    const options = capacityOptions(4);
    expect(options.map((o) => o.value)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(options.filter((o) => o.disabled).map((o) => o.value)).toEqual([2, 3]);
  });

  it("라운드 수를 늘리면 무작위로 채우고, 줄이면 뒤에서 자른다", () => {
    expect(withRoundCount(SETTINGS, 5).rounds).toEqual([
      "random",
      "poke-out",
      "random",
      "random",
      "random",
    ]);
    expect(withRoundCount(SETTINGS, 2).rounds).toEqual(["random", "poke-out"]);
  });

  it("라운드 게임은 그 라운드만 바꾸고 원래 설정은 그대로 둔다", () => {
    const next = withRoundGame(SETTINGS, 0, "poke-out");
    expect(next.rounds).toEqual(["poke-out", "poke-out", "random"]);
    expect(SETTINGS.rounds[0]).toBe("random");
  });

  it("선택지: 무작위 + 등록된 게임, 난이도는 게임들이 가진 값", () => {
    // 첫 줄은 무작위, 그 뒤는 등록된 게임 순서 그대로 (게임이 늘어도 이 테스트는 고치지 않는다)
    expect(GAME_OPTION_IDS).toEqual(["random", ...Object.keys(games)]);
    expect(GAME_OPTION_IDS.length).toBeGreaterThan(1);
    // 게임들의 난이도는 normal·hard뿐이다 (여의봉은 normal만, "쉬움"을 가진 게임은 없다)
    expect(DIFFICULTY_IDS).toEqual(["normal", "hard"]);
    expect(gameName("poke-out", "ko")).toBe("여의봉 게임");
    expect(gameName("gugudan", "ko")).toBe(texts.gugudan.ko.name);
  });
});

describe("난이도 고정 표시 (SPEC Q3)", () => {
  it("난이도가 하나뿐인 게임만 고정이다", () => {
    // 여의봉은 difficulties: ["normal"] 하나, 구구단은 normal·hard 둘
    expect(isDifficultyFixed("poke-out")).toBe(true);
    expect(isDifficultyFixed("gugudan")).toBe(false);
  });

  it("무작위·미등록 라운드는 고정이 아니다 (어느 게임이 나올지 라운드 시작 때 정해진다)", () => {
    expect(isDifficultyFixed("random")).toBe(false);
    expect(isDifficultyFixed("없는-게임")).toBe(false);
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
  });

  it("정원 → 라운드 게임 → 난이도 순서로 가린다", () => {
    const bad = { capacity: 2, rounds: ["없는-게임"], difficulty: "nightmare" };
    expect(badSettingsReason(bad, 5)).toBe("capacity");
    expect(badSettingsReason({ ...bad, capacity: 12 }, 5)).toBe("rounds");
  });

  it("셋 다 맞으면 null (서버가 더 아는 경우)", () => {
    expect(badSettingsReason(SETTINGS, 2)).toBeNull();
  });
});

describe("gameT (씬 문구)", () => {
  it("그 언어의 게임 i18n을 쓰고, 없는 키·모르는 게임은 키 그대로", () => {
    expect(gameT("poke-out", "ko")("dummy")).toBe("허수아비");
    expect(gameT("poke-out", "ko")("no-such-key")).toBe("no-such-key");
    expect(gameT("no-such-game", "ko")("dummy")).toBe("dummy");
  });

  it("영어는 영어 문구를 쓴다 (M6-2)", () => {
    expect(gameT("poke-out", "en")("dummy")).toBe(texts["poke-out"].en.dummy);
    expect(gameName("poke-out", "en")).toBe(texts["poke-out"].en.name);
    expect(gameName("poke-out", "en")).not.toBe(gameName("poke-out", "ko"));
  });

  it("{자리}는 vars로 채운다 (씬 계약 t(key, vars?))", () => {
    expect(gameT("flags", "ko")("submit", { picked: 2, total: 5 })).toBe("제출 (2/5)");
    expect(gameT("flags", "en")("submit", { picked: 2, total: 5 })).toBe("Submit (2/5)");
    // 넘기지 않은 자리는 그대로 둔다 (빈칸이 되면 무슨 글인지 알 수 없다)
    expect(gameT("flags", "ko")("submit", { picked: 2 })).toBe("제출 (2/{total})");
  });
});
