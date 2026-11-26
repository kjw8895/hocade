import { describe, expect, it } from "vitest";
import { createRunDetector, DOUBLE_TAP_MS, RUN_GRACE_MS } from "./run";

const R = { x: 1, y: 0 };
const UP = { x: 0, y: -1 };
const L = { x: -1, y: 0 };
const DOWN = { x: 0, y: 1 };
const STOP = { x: 0, y: 0 };

/** [시각(ms), 이동] 순서대로 넣고 마지막 결과 */
function play(frames: [number, { x: number; y: number } | undefined][]): boolean[] {
  const d = createRunDetector();
  return frames.map(([t, m]) => d.update(m, t));
}

describe("달리기 (이동 2연타)", () => {
  it("한 번 누르면 걷기", () => {
    expect(
      play([
        [0, R],
        [100, R],
      ]),
    ).toEqual([false, false]);
  });

  it("떼고 DOUBLE_TAP_MS 안에 같은 방향으로 다시 누르면 달리기, 누르고 있는 동안 유지", () => {
    expect(
      play([
        [0, R],
        [50, STOP],
        [50 + DOUBLE_TAP_MS, R],
        [1000, R],
      ]),
    ).toEqual([false, false, true, true]);
  });

  it("DOUBLE_TAP_MS를 넘기면 걷기", () => {
    expect(
      play([
        [0, R],
        [50, STOP],
        [51 + DOUBLE_TAP_MS, R],
      ]),
    ).toEqual([false, false, false]);
  });

  it("다른 방향(45° 초과)으로 다시 누르면 걷기, 45° 이내(대각선)는 달리기", () => {
    expect(
      play([
        [0, R],
        [50, STOP],
        [100, UP],
      ])[2],
    ).toBe(false);
    expect(
      play([
        [0, R],
        [50, STOP],
        [100, { x: 1, y: -1 }],
      ])[2],
    ).toBe(true);
  });

  it("달리는 중 방향을 바꿔도 계속 달리고, 멈추면 풀린다", () => {
    expect(
      play([
        [0, R],
        [50, STOP],
        [100, R],
        [200, UP],
        [300, STOP],
        [2000, UP],
      ]),
    ).toEqual([false, false, true, true, false, false]);
  });

  it("터치 조이스틱처럼 아날로그 값도 같은 규칙 (길이와 상관없이 방향만 본다)", () => {
    expect(
      play([
        [0, { x: 0.3, y: 0.1 }],
        [80, STOP],
        [200, { x: 0.9, y: 0.2 }],
      ])[2],
    ).toBe(true);
  });

  it("이동 값이 없으면(undefined) 멈춘 것으로 본다", () => {
    expect(
      play([
        [0, R],
        [50, undefined],
        [100, R],
      ]),
    ).toEqual([false, false, true]);
  });

  describe("방향 전환 중 끊김 방지 (RUN_GRACE_MS)", () => {
    // 2연타로 달리기 시작 → 300ms에 잠깐 멈춤
    const running: [number, { x: number; y: number }][] = [
      [0, R],
      [50, STOP],
      [100, R],
      [300, STOP],
    ];

    it("달리다 잠깐 끊겼다가 반대 방향(좌우)으로 이어지면 계속 달린다", () => {
      expect(play([...running, [300 + RUN_GRACE_MS, L]]).at(-1)).toBe(true);
    });

    it("상하 전환도 같다", () => {
      const vertical: [number, { x: number; y: number }][] = [
        [0, UP],
        [50, STOP],
        [100, UP],
        [300, STOP],
        [340, DOWN],
      ];
      expect(play(vertical).at(-1)).toBe(true);
    });

    it("끊긴 동안은 false (서버는 멈춘 것으로 본다)", () => {
      expect(play([...running, [320, STOP]]).at(-1)).toBe(false);
    });

    it("유예 시간을 넘기면 풀린다 (다른 방향은 2연타도 아님)", () => {
      expect(play([...running, [301 + RUN_GRACE_MS, L]]).at(-1)).toBe(false);
    });

    it("걷다가 끊긴 경우에는 이어 달리지 않는다", () => {
      expect(
        play([
          [0, R],
          [1000, STOP],
          [1050, L],
        ]).at(-1),
      ).toBe(false);
    });
  });
});
