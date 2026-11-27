import { describe, expect, it } from "vitest";
import { createTouchState, joystickVector, touchLayout, touchToInput } from "./touch";

const O = { x: 100, y: 100 };

describe("joystickVector", () => {
  it("중심과 데드존 안쪽은 정지", () => {
    expect(joystickVector(O, O, 50)).toEqual({ x: 0, y: 0 });
    expect(joystickVector(O, { x: 107, y: 100 }, 50)).toEqual({ x: 0, y: 0 }); // 0.14
  });

  it("데드존 바로 밖부터 움직인다", () => {
    expect(joystickVector(O, { x: 108, y: 100 }, 50)).toEqual({ x: 0.16, y: 0 });
  });

  it("방향: 오른쪽 +x, 아래 +y", () => {
    expect(joystickVector(O, { x: 125, y: 100 }, 50)).toEqual({ x: 0.5, y: 0 });
    expect(joystickVector(O, { x: 100, y: 75 }, 50)).toEqual({ x: 0, y: -0.5 });
  });

  it("반지름 밖으로 끌면 길이 1로 자른다", () => {
    expect(joystickVector(O, { x: 300, y: 100 }, 50)).toEqual({ x: 1, y: 0 });
    const v = joystickVector(O, { x: 200, y: 200 }, 50);
    expect(v).toEqual({ x: 0.707, y: 0.707 });
  });
});

describe("touchLayout", () => {
  it("move → 조이스틱, action1·2 → 버튼", () => {
    expect(touchLayout(["move", "action1"])).toEqual({ joystick: true, buttons: ["action1"] });
    expect(touchLayout(["action2", "action1"])).toEqual({
      joystick: false,
      buttons: ["action1", "action2"],
    });
  });

  it("number만 있으면 터치 UI 없음 (씬이 숫자 입력을 그림)", () => {
    expect(touchLayout(["number"])).toEqual({ joystick: false, buttons: [] });
  });

  it("direction만 있으면 터치 UI 없음 (씬이 방향 버튼을 그림)", () => {
    expect(touchLayout(["direction"])).toEqual({ joystick: false, buttons: [] });
  });
});

describe("touchToInput", () => {
  it("선언한 액션만 채운다", () => {
    const s = createTouchState();
    s.move = { x: 0.5, y: -1 };
    s.action1 = true;
    s.action2 = true;
    expect(touchToInput(s, ["move", "action1"])).toEqual({
      move: { x: 0.5, y: -1 },
      action1: true,
    });
  });

  it("action1At은 action1을 선언했고 누른 시각이 있을 때만 싣는다", () => {
    const s = createTouchState();
    expect("action1At" in touchToInput(s, ["action1"])).toBe(false);
    s.action1At = 500;
    expect(touchToInput(s, ["action1"])).toEqual({ action1: false, action1At: 500 });
    expect("action1At" in touchToInput(s, ["move"])).toBe(false);
  });

  it("반환값은 내부 상태와 분리된 복사본", () => {
    const s = createTouchState();
    const input = touchToInput(s, ["move"]);
    s.move.x = 1;
    expect(input.move).toEqual({ x: 0, y: 0 });
  });
});
