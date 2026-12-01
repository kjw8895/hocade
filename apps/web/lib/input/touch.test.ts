import { describe, expect, it } from "vitest";
import {
  clearTouchEdges,
  createTouchState,
  joystickMag,
  joystickVector,
  RUN_AT,
  RUN_OFF,
  touchLayout,
  touchToInput,
} from "./touch";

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

describe("joystickMag", () => {
  it("반지름 기준 배율. joystickVector와 달리 1로 자르지 않는다", () => {
    expect(joystickMag(O, O, 50)).toBe(0);
    expect(joystickMag(O, { x: 125, y: 100 }, 50)).toBe(0.5);
    expect(joystickMag(O, { x: 150, y: 100 }, 50)).toBe(1);
    // 링 밖까지 민 만큼 1을 넘는다 → 달리기 판단에 쓴다
    expect(joystickMag(O, { x: 175, y: 100 }, 50)).toBe(1.5);
  });

  it("달리기 경계: 켜짐(RUN_AT)이 꺼짐(RUN_OFF)보다 바깥이라 경계에서 깜빡이지 않는다", () => {
    expect(RUN_AT).toBeGreaterThan(RUN_OFF);
    expect(RUN_OFF).toBeGreaterThan(1); // 걷기 최고속(길이 1)보다 더 밀어야 달린다
  });
});

describe("touchLayout", () => {
  it("move → 조이스틱, action1·2 → 버튼", () => {
    expect(touchLayout(["move", "action1"])).toEqual({
      joystick: true,
      buttons: ["action1"],
      run: false,
    });
    expect(touchLayout(["action2", "action1"])).toEqual({
      joystick: false,
      buttons: ["action1", "action2"],
      run: false,
    });
  });

  it("run은 버튼을 만들지 않는다 (조이스틱을 바깥까지 밀어 켠다, M4-17)", () => {
    expect(touchLayout(["move", "action1", "run"])).toEqual({
      joystick: true,
      buttons: ["action1"],
      run: true,
    });
  });

  it("number만 있으면 터치 UI 없음 (씬이 숫자 입력을 그림)", () => {
    expect(touchLayout(["number"])).toEqual({ joystick: false, buttons: [], run: false });
  });

  it("buttons가 false면 action1을 선언해도 버튼이 없다 (touchButtons: false, 눈치 숫자)", () => {
    expect(touchLayout(["direction", "action1"], false)).toEqual({
      joystick: false,
      buttons: [],
      run: false,
    });
  });

  it("direction만 있으면 터치 UI 없음 (씬이 방향 버튼을 그림)", () => {
    expect(touchLayout(["direction"])).toEqual({ joystick: false, buttons: [], run: false });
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

  it("짧은 탭(tapped): 이미 뗐어도 비우기 전까지는 눌린 것으로 읽는다 (SPEC M5-53)", () => {
    const s = createTouchState();
    s.tapped.action1 = true; // 눌렀다가 읽기 전에 뗐다 (action1은 false)
    s.tapped.action2 = true;
    expect(touchToInput(s, ["action1", "action2"])).toEqual({ action1: true, action2: true });
    clearTouchEdges(s);
    expect(touchToInput(s, ["action1", "action2"])).toEqual({ action1: false, action2: false });
  });

  it("clearTouchEdges는 에지만 비우고 누르고 있는 상태는 그대로 둔다", () => {
    const s = createTouchState();
    s.action1 = true;
    s.tapped.action1 = true;
    s.action1At = 300;
    clearTouchEdges(s);
    expect(s).toMatchObject({
      action1: true,
      action1At: null,
      tapped: { action1: false, action2: false },
    });
    expect(touchToInput(s, ["action1"])).toEqual({ action1: true });
  });

  it("run은 run을 선언한 게임에만 싣는다", () => {
    const s = createTouchState();
    expect("run" in touchToInput(s, ["move"])).toBe(false);
    expect(touchToInput(s, ["move", "run"])).toEqual({ move: { x: 0, y: 0 }, run: false });
    s.run = true;
    expect(touchToInput(s, ["move", "run"])).toEqual({ move: { x: 0, y: 0 }, run: true });
  });

  it("반환값은 내부 상태와 분리된 복사본", () => {
    const s = createTouchState();
    const input = touchToInput(s, ["move"]);
    s.move.x = 1;
    expect(input.move).toEqual({ x: 0, y: 0 });
  });
});
