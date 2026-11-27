// M4-15·M4-16: 판 전체 예측과 입력 만들기 도우미 (ADR-23, ADR-24)
import type { RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { latchButtons, predictWorld } from "./predict";

/** 틱마다 받은 입력 한 벌을 기록하는 더미: 어떤 입력이 어떤 순서로 쓰였는지 본다 */
type Log = string[];
const rules = {
  step: (s: Log, frame: Record<string, unknown>) => [...s, JSON.stringify(frame)],
} as unknown as RealtimeRules;
const run = (mine: unknown[], ticks: number, moving: boolean, held = {}) =>
  (predictWorld(rules, [], held, "me", mine, ticks, moving, 50) as Log).map((f) => JSON.parse(f));

describe("predictWorld", () => {
  it("내 입력을 순서대로 한 틱씩, 상대는 마지막 입력을 계속 누른 채로 진행한다", () => {
    expect(run(["a", "b"], 2, true, { you: "r" })).toEqual([
      { you: "r", me: "a" },
      { you: "r", me: "b" },
    ]);
  });

  it("서버가 보낸 내 마지막 입력(held.me)은 쓰지 않는다 — 내 것은 내 입력 목록이 정한다", () => {
    expect(run([], 1, false, { me: "old", you: "r" })).toEqual([{ you: "r" }]);
  });

  it("움직이는 중에는 모자란 틱을 내 입력 앞에 둔다 (내 입력이 가는 동안 서버는 입력 없이 진행)", () => {
    expect(run(["a"], 3, true)).toEqual([{}, {}, { me: "a" }]);
  });

  it("멈춘 뒤에는 모자란 틱을 내 입력 뒤에 둔다", () => {
    expect(run(["a", "stop"], 4, false)).toEqual([{ me: "a" }, { me: "stop" }, {}, {}]);
  });

  it("틱 수가 내 입력보다 적어도 내 입력은 모두 쓴다", () => {
    expect(run(["a", "b", "c"], 1, true)).toEqual([{ me: "a" }, { me: "b" }, { me: "c" }]);
  });

  it("0틱이면 서버 상태 그대로", () => {
    expect(run([], 0, false)).toEqual([]);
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
