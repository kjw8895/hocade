// 결과 값 글: 게임 metric별 단위, 10초세기의 기록 + 오차 (M5-11)
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import ko from "../i18n/messages/ko.json";
import {
  describeEntry,
  describeValue,
  formatEntry,
  formatValue,
  type ValueText,
} from "./resultText";

// 화면과 같은 메시지로 잰다 (단위 문구가 바뀌면 여기서 잡힌다, lib/i18n/useValueText와 같은 모양)
const message = createTranslator({ locale: "ko", messages: ko, namespace: "value" });
const t: ValueText = {
  points: (value) => message("points", { value }),
  seconds: (value) => message("seconds", { value }),
  labeled: (label, value) => message("labeled", { label, value }),
  noRecord: () => message("noRecord"),
};

describe("describeValue", () => {
  it("points는 점수 (게임을 모르거나 최종 순위면 점수로 본다)", () => {
    expect(formatValue("gugudan", 7, undefined, t)).toBe("7점");
    expect(formatValue(null, -2, undefined, t)).toBe("-2점");
    expect(formatValue("no-such-game", 3, undefined, t)).toBe("3점");
  });

  it("survival은 0.1초 (여의봉, 기존 표시 그대로)", () => {
    expect(formatValue("poke-out", 41_234, undefined, t)).toBe("41.2초");
  });

  it("10초세기: 기록이 main, 오차가 sub (1/100초)", () => {
    expect(describeValue("ten-seconds", 230, 9_770, t)).toEqual({
      main: "9.77초",
      sub: "오차 0.23초",
    });
    expect(formatValue("ten-seconds", 0, 10_000, t)).toBe("10.00초 · 오차 0.00초");
  });

  it("10초세기: 멈추지 않아 기록이 없으면 오차만", () => {
    expect(describeValue("ten-seconds", 10_000, undefined, t)).toEqual({ main: "오차 10.00초" });
  });
});

describe("describeEntry (M5-31: 기록 없음)", () => {
  it("기록이 있으면 describeValue와 같다", () => {
    expect(describeEntry("ten-seconds", { value: 230, record: 9_770 }, t)).toEqual(
      describeValue("ten-seconds", 230, 9_770, t),
    );
    expect(formatEntry("poke-out", { value: 41_234 }, t, "ko", true)).toBe("41.2초");
  });

  it("기록이 없으면 여럿일 때는 빈 글(순위만), 혼자일 때는 기록 없음", () => {
    const none = { value: 0, noRecord: true as const };
    expect(formatEntry("poke-out", none, t)).toBe("");
    expect(formatEntry("poke-out", none, t, "ko", true)).toBe("기록 없음");
  });
});
