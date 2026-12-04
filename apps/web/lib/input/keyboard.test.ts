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
      keys: [],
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

  it("number는 가장 나중에 누른 숫자 키 (일반·숫자패드)", () => {
    expect(keysToInput(["Digit3"], ["number"]).number).toBe(3);
    expect(keysToInput(["Digit3", "Numpad7"], ["number"]).number).toBe(7);
    expect(keysToInput(["Numpad7", "Digit0"], ["number"]).number).toBe(0);
    expect(keysToInput(["KeyA"], ["number"]).number).toBeUndefined();
  });

  const keysOf = (downs: string[]) => keysToInput([], ["number"], DEFAULT_BINDINGS, downs).keys;

  it("keys는 새로 눌린 숫자를 누른 순서대로, 같은 숫자 연속도 각각", () => {
    expect(keysOf(["Digit7", "Digit7"])).toEqual([
      { t: "digit", d: 7 },
      { t: "digit", d: 7 },
    ]);
    expect(keysOf(["Numpad2", "Digit2", "Numpad5"])).toEqual([
      { t: "digit", d: 2 },
      { t: "digit", d: 2 },
      { t: "digit", d: 5 },
    ]);
    expect(keysOf(["KeyA", "Space"])).toEqual([]);
  });

  it("제출·지우기도 같은 목록에 순서대로 들어간다 (Enter·Backspace)", () => {
    expect(keysOf(["Enter"])).toEqual([{ t: "submit" }]);
    expect(keysOf(["NumpadEnter"])).toEqual([{ t: "submit" }]);
    expect(keysOf(["Backspace"])).toEqual([{ t: "back" }]);
    expect(keysOf(["Delete"])).toEqual([{ t: "back" }]);
  });

  it("한 번 읽는 사이에 두 번 제출해도 뭉개지지 않는다", () => {
    expect(keysOf(["Digit7", "Enter", "Digit8", "Enter"])).toEqual([
      { t: "digit", d: 7 },
      { t: "submit" },
      { t: "digit", d: 8 },
      { t: "submit" },
    ]);
  });

  const dirsOf = (downs: string[]) => keysToInput([], ["direction"], DEFAULT_BINDINGS, downs).dirs;

  it("dirs는 새로 눌린 방향을 누른 순서대로, 같은 방향 연속도 각각", () => {
    expect(dirsOf(["ArrowLeft", "ArrowRight", "ArrowLeft"])).toEqual(["left", "right", "left"]);
    expect(dirsOf(["ArrowDown", "ArrowDown"])).toEqual(["down", "down"]);
    expect(dirsOf(["KeyA", "KeyD", "KeyW", "KeyS"])).toEqual(["left", "right", "up", "down"]);
    expect(dirsOf(["Space", "Digit7"])).toEqual([]);
  });

  it("dirs는 에지라 누르고 있어도 한 번만 들어온다 (문제 풀이형 공통 규칙)", () => {
    // pressed에 방향키가 들어 있어도 downs(새로 눌린 키)가 비면 dirs도 빈다
    expect(keysToInput(["ArrowLeft"], ["direction"], DEFAULT_BINDINGS, []).dirs).toEqual([]);
  });

  it("direction은 move를 채우지 않는다 (상태값이 아니다)", () => {
    expect(keysToInput(["ArrowLeft"], ["direction"], DEFAULT_BINDINGS, ["ArrowLeft"])).toEqual({
      dirs: ["left"],
    });
  });

  it("direction을 선언하지 않으면 dirs를 채우지 않는다", () => {
    const input = keysToInput(["Space"], ["action1"], DEFAULT_BINDINGS, ["ArrowLeft"]);
    expect(input).toEqual({ action1: true });
  });

  it("direction도 키 재설정을 따른다", () => {
    const bindings = { ...DEFAULT_BINDINGS, left: ["KeyZ"] };
    expect(keysToInput([], ["direction"], bindings, ["ArrowLeft", "KeyZ"]).dirs).toEqual(["left"]);
  });

  it("number를 선언하지 않으면 keys를 채우지 않는다", () => {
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
    down(
      code: string,
      preventDefault = vi.fn(),
      extra: { timeStamp?: number; repeat?: boolean } = {},
    ) {
      handlers.keydown?.forEach((h) =>
        h({ code, repeat: extra.repeat ?? false, timeStamp: extra.timeStamp ?? 0, preventDefault }),
      );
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

    expect(input.read().keys).toEqual([
      { t: "digit", d: 7 },
      { t: "digit", d: 7 },
    ]);
    input.dispose();
  });

  it("읽고 나면 keys가 비워진다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["number"], DEFAULT_BINDINGS, target as unknown as Window);

    target.down("Digit4");
    target.down("Enter");
    expect(input.read().keys).toEqual([{ t: "digit", d: 4 }, { t: "submit" }]);
    expect(input.read().keys).toEqual([]);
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

  it("action1At은 지난 읽기 이후 action1을 처음 누른 이벤트 시각이고, 읽으면 비워진다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["action1"], DEFAULT_BINDINGS, target as unknown as Window);

    expect("action1At" in input.read()).toBe(false);
    target.down("Space", vi.fn(), { timeStamp: 1234.5 });
    target.up("Space");
    target.down("KeyJ", vi.fn(), { timeStamp: 1300 }); // 같은 읽기 사이 두 번째는 버린다
    expect(input.read()).toEqual({ action1: true, action1At: 1234.5 });
    expect("action1At" in input.read()).toBe(false);
    input.dispose();
  });

  it("action1At: 키 반복(누르고 있기)과 다른 키는 세지 않는다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["action1"], DEFAULT_BINDINGS, target as unknown as Window);

    target.down("Space", vi.fn(), { timeStamp: 10, repeat: true });
    target.down("KeyA", vi.fn(), { timeStamp: 20 });
    expect("action1At" in input.read()).toBe(false);
    input.dispose();
  });

  it("action1을 선언하지 않으면 action1At이 없다", () => {
    const target = fakeTarget();
    const input = createKeyboardInput(["move"], DEFAULT_BINDINGS, target as unknown as Window);
    target.down("Space", vi.fn(), { timeStamp: 10 });
    expect("action1At" in input.read()).toBe(false);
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
