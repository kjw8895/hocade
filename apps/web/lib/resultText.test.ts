// 결과 값 글: 게임 metric별 단위, 10초세기의 기록 + 오차 (M5-11)
import { describe, expect, it } from "vitest";
import { describeValue, formatValue } from "./resultText";

describe("describeValue", () => {
  it("points는 점수 (게임을 모르거나 최종 순위면 점수로 본다)", () => {
    expect(formatValue("gugudan", 7)).toBe("7점");
    expect(formatValue(null, -2)).toBe("-2점");
    expect(formatValue("no-such-game", 3)).toBe("3점");
  });

  it("survival은 0.1초 (여의봉, 기존 표시 그대로)", () => {
    expect(formatValue("poke-out", 41_234)).toBe("41.2초");
  });

  it("10초세기: 기록이 main, 오차가 sub (1/100초)", () => {
    expect(describeValue("ten-seconds", 230, 9_770)).toEqual({
      main: "9.77초",
      sub: "오차 0.23초",
    });
    expect(formatValue("ten-seconds", 0, 10_000)).toBe("10.00초 · 오차 0.00초");
  });

  it("10초세기: 멈추지 않아 기록이 없으면 오차만", () => {
    expect(describeValue("ten-seconds", 10_000)).toEqual({ main: "오차 10.00초" });
  });
});
