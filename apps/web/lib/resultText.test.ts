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

  it("게임 문구 pointsLabel이 있으면 그 단위, 최종 순위(게임 없음)는 점수 그대로 (땅따먹기, SPEC M5-86)", () => {
    expect(formatValue("tile-grab", 12, undefined, t)).toBe("12칸");
    expect(formatValue("tile-grab", 0, undefined, t, "en")).toBe("0 tiles");
    expect(formatValue(null, 12, undefined, t)).toBe("12점");
  });

  it("time에 scoring.decimals가 있으면 그 자리까지 (그린라이트 1ms, SPEC Q136)", () => {
    expect(formatValue("green-light", 287, undefined, t)).toBe("0.287초");
    expect(formatValue("green-light", 1000, undefined, t)).toBe("1.000초");
    // 없으면 1/100초 그대로 (10초세기)
    expect(formatValue("ten-seconds", 230, 9770, t)).toContain("9.77초");
  });

  it("scoring.decimals가 있으면 정수 value를 소수로 (원 그리기 0.1%, SPEC Q135)", () => {
    expect(formatValue("circle-draw", 873, undefined, t)).toBe("87.3%");
    expect(formatValue("circle-draw", 0, undefined, t, "en")).toBe("0.0%");
    expect(formatValue("circle-draw", 999, undefined, t)).toBe("99.9%");
    expect(formatEntry("circle-draw", { value: 0, eliminated: true }, t)).toBe("안 그렸어요");
  });

  it("points에 기록이 있으면 점수가 main, 그 점수에 닿은 시각이 sub (다른 색 한 칸, SPEC M5-65)", () => {
    expect(describeValue("odd-tile", 12, 21_340, t)).toEqual({ main: "12점", sub: "21.34초" });
    expect(formatValue("odd-tile", -2, 2_700, t)).toBe("-2점 · 2.70초");
    expect(formatValue("odd-tile", 0, undefined, t)).toBe("0점");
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

describe("describeEntry (M5-63: 눈치 숫자, metric number + 게임 탈락 문구)", () => {
  it("혼자 고른 숫자는 숫자 그대로 (점 없음)", () => {
    expect(formatEntry("unique-pick", { value: 7 }, t)).toBe("7");
    expect(formatEntry("unique-pick", { value: 3 }, t, "ko", true)).toBe("3");
  });

  it("겹치면 숫자 · 겹침 (게임 문구 eliminatedLabel)", () => {
    const out = { value: 7, record: 7, eliminated: true as const };
    expect(describeEntry("unique-pick", out, t)).toEqual({ main: "7", sub: "겹침" });
    expect(formatEntry("unique-pick", out, t, "en")).toBe("7 · Taken");
  });

  it("고르지 않으면 고르지 않음 (게임 문구 noPlayLabel). 혼자여도 같다", () => {
    const out = { value: 0, eliminated: true as const };
    expect(formatEntry("unique-pick", out, t)).toBe("고르지 않음");
    expect(formatEntry("unique-pick", out, t, "ko", true)).toBe("고르지 않음");
  });

  it("파이프 연결: 시간 안에 못 이으면 못 이었어요 (게임 문구 noPlayLabel), 이었으면 시간", () => {
    const out = { value: 0, eliminated: true as const };
    expect(formatEntry("pipe-connect", out, t)).toBe("못 이었어요");
    expect(formatEntry("pipe-connect", out, t, "en")).toBe("Not connected");
    expect(formatEntry("pipe-connect", { value: 23_450 }, t)).toBe("23.45초");
  });

  it("도형 맞추기: 시간 안에 못 채우면 못 채웠어요 (게임 문구 noPlayLabel), 채웠으면 시간", () => {
    const out = { value: 0, eliminated: true as const };
    expect(formatEntry("shape-fit", out, t)).toBe("못 채웠어요");
    expect(formatEntry("shape-fit", out, t, "en")).toBe("Not filled");
    expect(formatEntry("shape-fit", { value: 23_450 }, t)).toBe("23.45초");
  });

  it("게임 문구가 없는 게임은 그대로 탈락", () => {
    expect(formatEntry("ten-seconds", { value: 1, record: 10_100, eliminated: true }, t)).toBe(
      "10.10초 · 탈락",
    );
  });
});
