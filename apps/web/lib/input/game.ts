// 게임 화면에 넘기는 입력 하나로 묶기: 키보드 + 터치 합치기(merge) + 달리기(run) 판단.
// 달리기를 켜는 방법은 둘이고 하나만 켜져도 달린다: 키보드는 이동 2연타(run.ts),
// 터치는 조이스틱을 바깥까지 밀기(touch.ts RUN_AT) — M4-17.
// 게임 화면(데모 페이지, M4 이후 방 화면)은 이것만 쓴다.
import type { InputAction, StandardInput } from "@hocade/shared";
import { createKeyboardInput, DEFAULT_BINDINGS, type KeyBindings } from "./keyboard";
import { mergeInputs } from "./merge";
import { createRunDetector } from "./run";
import { clearTouchEdges, type TouchState, touchToInput } from "./touch";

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
      clearTouchEdges(touch); // 에지(누른 시각, 짧은 탭): 한 번 읽으면 비운다
      // 2연타 판정은 터치로 달리는 중에도 돌려 둔다 (상태를 놓치지 않게). 둘 중 하나라도 켜지면 달린다
      if (run) input.run = run.update(input.move, now()) || input.run === true;
      return input;
    },
    dispose: () => keyboard.dispose(),
  };
}
