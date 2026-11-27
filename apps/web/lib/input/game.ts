// 게임 화면에 넘기는 입력 하나로 묶기: 키보드 + 터치 합치기(merge) + 달리기(run) 판단.
// 게임 화면(데모 페이지, M4 이후 방 화면)은 이것만 쓴다.
import type { InputAction, StandardInput } from "@hocade/shared";
import { createKeyboardInput, DEFAULT_BINDINGS, type KeyBindings } from "./keyboard";
import { mergeInputs } from "./merge";
import { createRunDetector } from "./run";
import { type TouchState, touchToInput } from "./touch";

export interface GameInput {
  read(): StandardInput;
  dispose(): void;
}

export function createGameInput(
  actions: readonly InputAction[],
  touch: TouchState,
  opts: { bindings?: KeyBindings; now?: () => number; target?: Window } = {},
): GameInput {
  const keyboard = createKeyboardInput(actions, opts.bindings ?? DEFAULT_BINDINGS, opts.target);
  const run = actions.includes("run") ? createRunDetector() : null;
  const now = opts.now ?? (() => performance.now());

  return {
    read() {
      const input = mergeInputs(keyboard.read(), touchToInput(touch, actions));
      touch.action1At = null; // 에지: 한 번 읽으면 비운다
      if (run) input.run = run.update(input.move, now());
      return input;
    },
    dispose: () => keyboard.dispose(),
  };
}
