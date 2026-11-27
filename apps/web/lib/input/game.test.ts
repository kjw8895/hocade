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

  it("터치 조이스틱 2연타 → run (키보드와 같은 규칙)", () => {
    const { input, touch, at } = setup(["move", "run"]);
    touch.move = { x: 0, y: 0.8 };
    expect(input.read().run).toBe(false);
    touch.move = { x: 0, y: 0 };
    at(100);
    input.read();
    touch.move = { x: 0.1, y: 1 };
    at(200);
    expect(input.read().run).toBe(true);
  });

  it("터치 action1At은 한 번 읽으면 비워진다 (에지)", () => {
    const { input, touch } = setup(["action1"]);
    touch.action1At = 1500;
    expect(input.read().action1At).toBe(1500);
    expect(touch.action1At).toBeNull();
    expect("action1At" in input.read()).toBe(false);
  });
});
