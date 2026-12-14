// 폭탄 반짝임 (SPEC Q137): 10초 전에는 꺼져 있고, 10초부터 초당 2번에서 6번으로 점점 빨라진다
import { describe, expect, it } from "vitest";
import { blinkOn } from "./blink";
import { BOMB, STEP_MS } from "./rules";

const sec = (s: number) => Math.round((s * 1000) / STEP_MS);

/** 남은 시간 [from, to)초 사이에 꺼짐 → 켜짐으로 바뀐 횟수 */
function flashes(from: number, to: number): number {
  let n = 0;
  let prev = blinkOn(sec(from));
  for (let left = sec(from) - 1; left >= sec(to); left--) {
    const on = blinkOn(left);
    if (on && !prev) n++;
    prev = on;
  }
  return n;
}

describe("폭탄 반짝임", () => {
  it("남은 시간이 10초보다 많으면 반짝이지 않는다", () => {
    for (let left = BOMB.fuseSteps; left > BOMB.hideSteps; left--) {
      expect(blinkOn(left)).toBe(false);
    }
  });

  it("10초가 되는 걸음에 켜지며 시작한다", () => {
    expect(blinkOn(BOMB.hideSteps)).toBe(true);
  });

  it("점점 빨라진다: 처음 1초는 2번 남짓, 마지막 1초는 6번 가까이", () => {
    expect(flashes(10, 9)).toBe(2);
    expect(flashes(1, 0)).toBeGreaterThanOrEqual(5);
    expect(flashes(1, 0)).toBeLessThanOrEqual(6);
    expect(flashes(5, 4)).toBeGreaterThan(flashes(10, 9));
    expect(flashes(1, 0)).toBeGreaterThan(flashes(5, 4));
  });
});
