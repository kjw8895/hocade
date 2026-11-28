import { describe, expect, it } from "vitest";
import { mergeInputs } from "./merge";

describe("mergeInputs", () => {
  it("조이스틱이 가만히 있으면 키보드 이동", () => {
    expect(
      mergeInputs(
        { move: { x: 1, y: 0 }, action1: false },
        { move: { x: 0, y: 0 }, action1: false },
      ),
    ).toEqual({ move: { x: 1, y: 0 }, action1: false });
  });

  it("조이스틱이 움직이면 터치 이동이 우선", () => {
    expect(mergeInputs({ move: { x: 1, y: 0 } }, { move: { x: 0, y: -0.5 } })).toEqual({
      move: { x: 0, y: -0.5 },
    });
  });

  it("버튼은 둘 중 하나라도 눌리면 눌림", () => {
    expect(mergeInputs({ action1: false }, { action1: true })).toEqual({ action1: true });
    expect(mergeInputs({ action1: true }, { action1: false })).toEqual({ action1: true });
  });

  it("터치 달리기(조이스틱을 바깥까지 밀기)가 합쳐진다", () => {
    expect(mergeInputs({ move: { x: 1, y: 0 } }, { move: { x: 1, y: 0 }, run: true }).run).toBe(
      true,
    );
    expect("run" in mergeInputs({ move: { x: 1, y: 0 } }, { move: { x: 1, y: 0 } })).toBe(false);
  });

  it("action1At은 키보드·터치 중 먼저 누른 쪽, 한쪽만 있으면 그 값", () => {
    expect(mergeInputs({ action1At: 300 }, { action1At: 200 }).action1At).toBe(200);
    expect(mergeInputs({ action1At: 100 }, { action1At: 200 }).action1At).toBe(100);
    expect(mergeInputs({}, { action1At: 200 }).action1At).toBe(200);
    expect(mergeInputs({ action1At: 100 }, {}).action1At).toBe(100);
    expect("action1At" in mergeInputs({}, {})).toBe(false);
  });
});
