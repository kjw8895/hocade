// M4-2: 두 스냅샷 사이 위치 계산
import { describe, expect, it } from "vitest";
import { CORRECTION_MS, DEFAULT_TICK_RATE, isIdle, lerpFactor } from "./netcode";

const TICK = 1000 / DEFAULT_TICK_RATE; // 50ms

describe("lerpFactor", () => {
  /** 10에서 20으로 가는 값을 now 시점에 그리면 */
  const at = (now: number) => 10 + (20 - 10) * lerpFactor(1000, now, TICK);

  it("시간 비율만큼 두 스냅샷 사이를 채운다", () => {
    expect(at(1000)).toBe(10);
    expect(at(1012.5)).toBe(12.5);
    expect(at(1025)).toBe(15);
    expect(at(1050)).toBe(20);
  });

  it("다음 스냅샷이 늦어도 앞질러 가지 않는다", () => {
    expect(at(1200)).toBe(20);
    expect(lerpFactor(1000, 1200, TICK)).toBe(1);
  });

  it("시계가 뒤로 가도 0 아래로 내려가지 않는다", () => {
    expect(lerpFactor(1000, 900, TICK)).toBe(0);
  });

  it("틱 간격이 0이거나 음수면 보간하지 않는다 (마지막 값 그대로)", () => {
    expect(lerpFactor(1000, 1010, 0)).toBe(1);
    expect(lerpFactor(1000, 1010, -5)).toBe(1);
  });

  it("상수는 ARCHITECTURE §7 값과 같다", () => {
    expect(CORRECTION_MS).toBe(100);
    expect(DEFAULT_TICK_RATE).toBe(20);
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
