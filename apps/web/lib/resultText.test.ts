// 결과 값 글: 게임 metric별 단위, 10초세기의 기록 + 오차 (M5-11)
import { createTranslator } from "next-intl";
import { texts } from "@hocade/games";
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
  eliminated: () => message("eliminated"),
};

describe("describeValue", () => {
  it("points는 점수 (게임을 모르거나 최종 순위면 점수로 본다)", () => {
    expect(formatValue("gugudan", 7, undefined, t)).toBe("7점");
    expect(formatValue(null, -2, undefined, t)).toBe("-2점");
    expect(formatValue("no-such-game", 3, undefined, t)).toBe("3점");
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
    expect(formatEntry("patience-stairs", { value: 41_234 }, t, "ko", true)).toBe("41.23초");
  });

  it("기록이 없으면 여럿일 때는 빈 글(순위만), 혼자일 때는 기록 없음", () => {
    const none = { value: 0, noRecord: true as const };
    expect(formatEntry("ten-seconds", none, t)).toBe("");
    expect(formatEntry("ten-seconds", none, t, "ko", true)).toBe("기록 없음");
    // 게임이 자기 문구(noRecordLabel)를 가지면 그것을 쓴다
    expect(formatEntry("patience-stairs", none, t, "ko", true)).toBe(
      texts["patience-stairs"].ko.noRecordLabel,
    );
  });
});

describe("describeEntry (M10-26: 탈락)", () => {
  it("기록이 있으면 기록이 main, 탈락이 sub. 혼자여도 같다", () => {
    const out = { value: 230, record: 10_230, eliminated: true as const };
    expect(describeEntry("ten-seconds", out, t)).toEqual({ main: "10.23초", sub: "탈락" });
    expect(formatEntry("ten-seconds", out, t, "ko", true)).toBe("10.23초 · 탈락");
  });

  it("멈추지 않아 기록이 없으면 탈락만", () => {
    const out = { value: 10_000, eliminated: true as const };
    expect(formatEntry("ten-seconds", out, t)).toBe("탈락");
    expect(formatEntry("ten-seconds", out, t, "ko", true)).toBe("탈락");
  });
});
