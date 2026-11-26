// M4-2: 두 스냅샷 사이 위치 계산
import { describe, expect, it } from "vitest";
import { DEFAULT_TICK_RATE, lerpFactor, RENDER_DELAY_MS } from "./netcode";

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
    expect(RENDER_DELAY_MS).toBe(100);
    expect(DEFAULT_TICK_RATE).toBe(20);
  });
});
