import type { InputAction } from "@hocade/shared";
import { describe, expect, it, vi } from "vitest";
import { createKeyboardInput, DEFAULT_BINDINGS, keysToInput } from "./keyboard";

const ALL: InputAction[] = ["move", "action1", "action2", "number"];

describe("keysToInput", () => {
  it("아무 키도 없으면 정지·버튼 해제", () => {
    expect(keysToInput([], ALL)).toEqual({
      move: { x: 0, y: 0 },
      action1: false,
      action2: false,
      digits: [],
      submit: false,
      back: false,
    });
  });

  it("방향키와 WASD는 같은 방향", () => {
    expect(keysToInput(["ArrowRight"], ["move"]).move).toEqual({ x: 1, y: 0 });
    expect(keysToInput(["KeyD"], ["move"]).move).toEqual({ x: 1, y: 0 });
    expect(keysToInput(["ArrowUp", "KeyA"], ["move"]).move).toEqual({ x: -1, y: -1 });
    expect(keysToInput(["KeyS"], ["move"]).move).toEqual({ x: 0, y: 1 });
  });

  it("반대 방향을 함께 누르면 그 축은 0", () => {
    expect(keysToInput(["ArrowLeft", "ArrowRight", "ArrowDown"], ["move"]).move).toEqual({
      x: 0,
      y: 1,
    });
  });

  it("버튼 액션", () => {
    expect(keysToInput(["Space"], ALL).action1).toBe(true);
    expect(keysToInput(["KeyJ"], ALL).action1).toBe(true);
    expect(keysToInput(["KeyK"], ALL).action2).toBe(true);
    expect(keysToInput(["KeyK"], ALL).action1).toBe(false);
  });

  it("number는 가장 나중에 누른 숫자 키 (일반·숫자패드)", () => {
    expect(keysToInput(["Digit3"], ["number"]).number).toBe(3);
    expect(keysToInput(["Digit3", "Numpad7"], ["number"]).number).toBe(7);
    expect(keysToInput(["Numpad7", "Digit0"], ["number"]).number).toBe(0);
    expect(keysToInput(["KeyA"], ["number"]).number).toBeUndefined();
  });

  it("digits는 새로 눌린 숫자를 누른 순서대로, 같은 숫자 연속도 각각", () => {
    expect(keysToInput([], ["number"], DEFAULT_BINDINGS, ["Digit7", "Digit7"]).digits).toEqual([
      7, 7,
    ]);
    expect(
      keysToInput([], ["number"], DEFAULT_BINDINGS, ["Numpad2", "Digit2", "Numpad5"]).digits,
    ).toEqual([2, 2, 5]);
    expect(keysToInput([], ["number"], DEFAULT_BINDINGS, ["KeyA", "Space"]).digits).toEqual([]);
  });

  it("submit·back은 에지 (Enter·Backspace)", () => {
    const of = (downs: string[]) => keysToInput([], ["number"], DEFAULT_BINDINGS, downs);
    expect(of(["Enter"]).submit).toBe(true);
    expect(of(["NumpadEnter"]).submit).toBe(true);
    expect(of(["Backspace"]).back).toBe(true);
    expect(of(["Delete"]).back).toBe(true);
    expect(of(["Digit1"]).submit).toBe(false);
    expect(of(["Digit1"]).back).toBe(false);
    // 한 번 읽는 사이에 둘 다 눌렀으면 둘 다 참
    expect(of(["Digit1", "Backspace", "Digit2", "Enter"])).toEqual({
      number: undefined,
      digits: [1, 2],
      submit: true,
      back: true,
    });
  });

  it("number를 선언하지 않으면 digits·submit·back을 채우지 않는다", () => {
    const input = keysToInput(["Space"], ["action1"], DEFAULT_BINDINGS, ["Digit7", "Enter"]);
    expect(input).toEqual({ action1: true });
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

/** vitest 환경이 node라 DOM이 없다. createKeyboardInput이 받는 target만 흉내 낸다 */
function fakeTarget() {
  const handlers: Record<string, ((e: unknown) => void)[]> = {};
  return {
    addEventListener(type: string, h: (e: unknown) => void) {
      (handlers[type] ??= []).push(h);
    },
    removeEventListener(type: string, h: (e: unknown) => void) {
      handlers[type] = (handlers[type] ?? []).filter((x) => x !== h);
    },
    down(code: string, preventDefault = vi.fn()) {
      handlers.keydown?.forEach((h) => h({ code, repeat: false, preventDefault }));
      return preventDefault;
    },
    up(code: string) {
      handlers.keyup?.forEach((h) => h({ code }));
    },
    count: (type: string) => (handlers[type] ?? []).length,
  };
}

describe("createKeyboardInput", () => {
  it("같은 숫자를 눌렀다 떼고 또 눌러도 둘 다 읽힌다 (77 유실 방지)", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["number"], DEFAULT_BINDINGS, target as unknown as Window);

    target.down("Digit7");
    target.up("Digit7");
    target.down("Digit7");
    target.up("Digit7");

    expect(input.read().digits).toEqual([7, 7]);
    input.dispose();
  });

  it("읽고 나면 digits·submit·back이 비워진다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["number"], DEFAULT_BINDINGS, target as unknown as Window);

    target.down("Digit4");
    target.down("Enter");
    expect(input.read()).toMatchObject({ digits: [4], submit: true, back: false });
    expect(input.read()).toMatchObject({ digits: [], submit: false, back: false });
    input.dispose();
  });

  it("백스페이스는 브라우저 기본 동작(뒤로가기)을 막는다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["number"], DEFAULT_BINDINGS, target as unknown as Window);

    expect(target.down("Backspace")).toHaveBeenCalledOnce();
    expect(target.down("Enter")).toHaveBeenCalledOnce();
    // 바인딩에 없는 키는 그대로 둔다
    expect(target.down("Digit7")).not.toHaveBeenCalled();
    input.dispose();
  });

  it("dispose하면 리스너를 뗀다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["number"], DEFAULT_BINDINGS, target as unknown as Window);
    expect(target.count("keydown")).toBe(1);
    input.dispose();
    expect(target.count("keydown")).toBe(0);
  });
});
