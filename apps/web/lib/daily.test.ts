// 오늘의 도전 시간 글 (SPEC M10-9)
import { describe, expect, it } from "vitest";
import { formatCountdown, formatDailyTime } from "./daily";

describe("formatDailyTime", () => {
  it("분:초.1/100초, 1/100초 아래는 버린다", () => {
    expect(formatDailyTime(72_409)).toBe("1:12.40");
    expect(formatDailyTime(5_000)).toBe("0:05.00");
    expect(formatDailyTime(599_999)).toBe("9:59.99");
    expect(formatDailyTime(600_000)).toBe("10:00.00");
    expect(formatDailyTime(-1)).toBe("0:00.00");
  });
});

describe("formatCountdown", () => {
  it("시:분:초, 초는 올린다", () => {
    expect(formatCountdown(31_683_000)).toBe("8:48:03");
    expect(formatCountdown(1)).toBe("0:00:01");
    expect(formatCountdown(0)).toBe("0:00:00");
  });
});
