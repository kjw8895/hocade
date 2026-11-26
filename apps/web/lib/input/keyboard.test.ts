import type { InputAction } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { DEFAULT_BINDINGS, keysToInput } from "./keyboard";

const ALL: InputAction[] = ["move", "action1", "action2", "number"];

describe("keysToInput", () => {
  it("아무 키도 없으면 정지·버튼 해제", () => {
    expect(keysToInput([], ALL)).toEqual({
      move: { x: 0, y: 0 },
      action1: false,
      action2: false,
    });
  });

  it("방향키와 WASD는 같은 방향", () => {
    expect(keysToInput(["ArrowRight"], ["move"]).move).toEqual({ x: 1, y: 0 });
    expect(keysToInput(["KeyD"], ["move"]).move).toEqual({ x: 1, y: 0 });
    expect(keysToInput(["ArrowUp", "KeyA"], ["move"]).move).toEqual({ x: -1, y: -1 });
    expect(keysToInput(["KeyS"], ["move"]).move).toEqual({ x: 0, y: 1 });
  });

  it("반대 방향을 함께 누르면 나중에 누른 쪽 (좌우·상하 모두)", () => {
    expect(keysToInput(["ArrowLeft", "ArrowRight", "ArrowDown"], ["move"]).move).toEqual({
      x: 1,
      y: 1,
    });
    expect(keysToInput(["ArrowRight", "ArrowLeft"], ["move"]).move).toEqual({ x: -1, y: 0 });
    expect(keysToInput(["ArrowDown", "ArrowUp"], ["move"]).move).toEqual({ x: 0, y: -1 });
    expect(keysToInput(["KeyW", "ArrowDown"], ["move"]).move).toEqual({ x: 0, y: 1 });
  });

  it("버튼 액션", () => {
    expect(keysToInput(["Space"], ALL).action1).toBe(true);
    expect(keysToInput(["KeyJ"], ALL).action1).toBe(true);
    expect(keysToInput(["KeyK"], ALL).action2).toBe(true);
    expect(keysToInput(["KeyK"], ALL).action1).toBe(false);
  });

  it("숫자는 가장 나중에 누른 숫자 키 (일반·숫자패드)", () => {
    expect(keysToInput(["Digit3"], ["number"])).toEqual({ number: 3 });
    expect(keysToInput(["Digit3", "Numpad7"], ["number"])).toEqual({ number: 7 });
    expect(keysToInput(["Numpad7", "Digit0"], ["number"])).toEqual({ number: 0 });
    expect(keysToInput(["KeyA"], ["number"])).toEqual({});
  });

  it("선언하지 않은 액션은 채우지 않는다", () => {
    expect(keysToInput(["Space", "ArrowLeft", "Digit1"], ["action1"])).toEqual({ action1: true });
  });

  it("키 재설정을 따른다", () => {
    const bindings = { ...DEFAULT_BINDINGS, action1: ["KeyZ"] };
    expect(keysToInput(["Space"], ["action1"], bindings)).toEqual({ action1: false });
    expect(keysToInput(["KeyZ"], ["action1"], bindings)).toEqual({ action1: true });
  });
});
