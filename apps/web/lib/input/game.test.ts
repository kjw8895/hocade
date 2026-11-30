import { describe, expect, it } from "vitest";
import { createGameInput } from "./game";
import { createTouchState } from "./touch";

// 키 이벤트는 EventTarget으로 흉내 낸다 (node 환경, DOM 동작은 e2e가 맡는다)
function setup(actions: Parameters<typeof createGameInput>[0]) {
  const target = new EventTarget();
  const touch = createTouchState();
  let t = 0;
  const input = createGameInput(actions, touch, {
    target: target as unknown as Window,
    now: () => t,
  });
  const key = (type: "keydown" | "keyup", code: string) =>
    target.dispatchEvent(Object.assign(new Event(type), { code, repeat: false }));
  return { input, touch, key, at: (ms: number) => (t = ms) };
}

describe("createGameInput", () => {
  it("run을 선언하지 않은 게임에는 run 값이 없다", () => {
    const { input } = setup(["move", "action1"]);
    expect(input.read()).toEqual({ move: { x: 0, y: 0 }, action1: false });
  });

  it("키보드 2연타 → run", () => {
    const { input, key, at } = setup(["move", "action1", "run"]);
    key("keydown", "ArrowRight");
    expect(input.read().run).toBe(false);
    key("keyup", "ArrowRight");
    at(80);
    expect(input.read()).toMatchObject({ move: { x: 0, y: 0 }, run: false });
    key("keydown", "ArrowRight");
    at(160);
    expect(input.read()).toMatchObject({ move: { x: 1, y: 0 }, run: true });
  });

  it("터치는 조이스틱을 바깥까지 밀면 run (2연타 없이, M4-17)", () => {
    const { input, touch } = setup(["move", "run"]);
    // 한 번도 떼지 않고 계속 밀고 있는 상황 — 2연타만으로는 절대 켜지지 않는다
    touch.move = { x: 0, y: 0.8 };
    expect(input.read().run).toBe(false);
    touch.run = true; // TouchControls가 RUN_AT을 넘겼다고 표시
    expect(input.read().run).toBe(true);
    touch.run = false; // RUN_OFF 안쪽으로 당김
    expect(input.read().run).toBe(false);
  });

  it("키보드 2연타와 터치 밀기는 하나만 켜져도 run", () => {
    const { input, touch, key, at } = setup(["move", "action1", "run"]);
    // 키보드로 달리는 중에는 조이스틱을 안 밀어도 run
    key("keydown", "ArrowRight");
    input.read();
    key("keyup", "ArrowRight");
    at(80);
    input.read();
    key("keydown", "ArrowRight");
    at(160);
    expect(input.read().run).toBe(true);
    // 키를 떼면 꺼지고, 그 상태에서 조이스틱만 밀어도 켜진다
    key("keyup", "ArrowRight");
    at(600);
    expect(input.read().run).toBe(false);
    touch.move = { x: 1, y: 0 };
    touch.run = true;
    at(700);
    expect(input.read().run).toBe(true);
  });

  it("읽기 사이에 눌렀다 뗀 터치 버튼은 다음 읽기에 한 번만 눌린 것으로 나온다 (SPEC M5-53)", () => {
    const { input, touch } = setup(["move", "action1"]);
    // TouchControls: pointerdown → pointerup이 한 프레임 안에 끝났다
    touch.action1 = true;
    touch.tapped.action1 = true;
    touch.action1 = false;
    expect(input.read().action1).toBe(true);
    expect(input.read().action1).toBe(false);
  });

  it("터치 버튼을 누르고 있으면 계속 눌린 것으로 나온다", () => {
    const { input, touch } = setup(["action1"]);
    touch.action1 = true;
    touch.tapped.action1 = true;
    expect([input.read().action1, input.read().action1, input.read().action1]).toEqual([
      true,
      true,
      true,
    ]);
  });

  it("터치 action1At은 한 번 읽으면 비워진다 (에지)", () => {
    const { input, touch } = setup(["action1"]);
    touch.action1At = 1500;
    expect(input.read().action1At).toBe(1500);
    expect(touch.action1At).toBeNull();
    expect("action1At" in input.read()).toBe(false);
  });
});
