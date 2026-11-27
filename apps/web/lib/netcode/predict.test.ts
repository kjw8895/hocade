// M4-3·M4-15: 예측 재적용과 입력 만들기 도우미 (ADR-23)
import type { RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { isIdle, latchButtons, replayUnacked } from "./predict";

/** 입력 x만큼 매 ms 움직이는 더미 */
const rules = {
  predict: (state: unknown, _me: string, input: unknown, dtMs: number) =>
    (state as number) + (input as number) * dtMs,
} as unknown as RealtimeRules;

describe("replayUnacked", () => {
  const inputs = [
    { seq: 1, input: 1 },
    { seq: 2, input: 2 },
    { seq: 3, input: -1 },
  ];

  it("ack 이후 입력을 순서대로 한 틱씩 다시 적용한다", () => {
    // 2·3번: 2×50 + (-1)×50
    expect(replayUnacked(rules, 0, "me", inputs, 1, 50)).toBe(50);
  });

  it("ack를 모르면 모두, 모두 쓰였으면 서버 상태 그대로", () => {
    expect(replayUnacked(rules, 0, "me", inputs, undefined, 50)).toBe(100);
    expect(replayUnacked(rules, 7, "me", inputs, 3, 50)).toBe(7);
  });

  it("predict가 없으면 서버 상태 그대로", () => {
    expect(replayUnacked({} as RealtimeRules, 7, "me", inputs, undefined, 50)).toBe(7);
  });
});

describe("isIdle (가만히 있으면 입력을 만들지 않는다)", () => {
  it("움직임·버튼이 없으면 가만히", () => {
    for (const i of [
      {},
      { move: { x: 0, y: 0 } },
      { action1: false, run: false },
      null,
      undefined,
    ]) {
      expect(isIdle(i)).toBe(true);
    }
  });

  it("움직이거나 버튼이 눌렸거나 에지 목록이 있으면 아니다", () => {
    for (const i of [
      { move: { x: 1, y: 0 } },
      { move: { x: 0, y: -0.5 } },
      { action1: true },
      { dirs: ["left"] },
    ]) {
      expect(isIdle(i)).toBe(false);
    }
  });
});

describe("latchButtons (틱 사이 탭을 그 틱에 담는다)", () => {
  it("지난 틱 이후 눌린 버튼을 true로 덮어쓴다", () => {
    expect(latchButtons({ move: { x: 1 }, action1: false }, new Set(["action1"]))).toEqual({
      move: { x: 1 },
      action1: true,
    });
  });

  it("눌린 게 없으면 그대로", () => {
    const i = { action1: false };
    expect(latchButtons(i, new Set())).toBe(i);
  });
});
