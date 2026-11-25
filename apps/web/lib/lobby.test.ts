import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_OPTIONS,
  GAME_OPTIONS,
  capacityOptions,
  gameName,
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
    expect(GAME_OPTIONS).toEqual([
      { id: "random", name: "무작위" },
      { id: "gugudan", name: "구구단" },
      { id: "poke-out", name: "여의봉 게임" },
    ]);
    // 구구단이 normal·hard, 여의봉이 normal. 어느 게임도 easy를 갖지 않아 "쉬움"은 생기지 않는다 (SPEC Q49)
    expect(DIFFICULTY_OPTIONS).toEqual([
      { id: "normal", name: "보통" },
      { id: "hard", name: "어려움" },
    ]);
    expect(gameName("poke-out")).toBe("여의봉 게임");
    expect(gameName("gugudan")).toBe("구구단");
  });
});
