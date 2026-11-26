// 키보드 → 표준 입력 (ARCHITECTURE §11.3). 매핑은 순수 함수(keysToInput)로 두고,
// DOM 이벤트 처리(createKeyboardInput)는 눌린 키 목록만 관리한다.
import type { InputAction, StandardInput } from "@hocade/shared";

/** KeyboardEvent.code 기준 키 배치. 키 재설정(M7-8)은 이 값을 바꿔 넘긴다 */
export interface KeyBindings {
  left: readonly string[];
  right: readonly string[];
  up: readonly string[];
  down: readonly string[];
  action1: readonly string[];
  action2: readonly string[];
}

export const DEFAULT_BINDINGS: KeyBindings = {
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
  action1: ["Space", "KeyJ"],
  action2: ["KeyK", "ShiftLeft"],
};

const DIGIT = /^(?:Digit|Numpad)([0-9])$/;

/**
 * 눌린 키(먼저 누른 순서) → 표준 입력. actions에 선언된 액션만 채운다.
 * move는 화면 좌표 기준(x 오른쪽 +, y 아래 +)이고 축마다 -1·0·1.
 * 반대 방향을 함께 누르면 **나중에 누른 쪽**으로 간다 (→ 누른 채 ← 누르면 왼쪽). 방향을 바꿀 때 멈추지 않게 한다.
 * number는 지금 눌려 있는 숫자 키 중 가장 나중에 누른 것.
 */
export function keysToInput(
  pressed: Iterable<string>,
  actions: readonly InputAction[],
  bindings: KeyBindings = DEFAULT_BINDINGS,
): StandardInput {
  const keys = [...pressed];
  const any = (codes: readonly string[]) => codes.some((c) => keys.includes(c));
  // 그 방향 키 중 가장 나중에 누른 위치 (없으면 -1)
  const last = (codes: readonly string[]) => Math.max(-1, ...codes.map((c) => keys.lastIndexOf(c)));
  const axis = (plus: readonly string[], minus: readonly string[]) => {
    const p = last(plus);
    const m = last(minus);
    return p === m ? 0 : p > m ? 1 : -1;
  };
  const input: StandardInput = {};

  if (actions.includes("move")) {
    input.move = { x: axis(bindings.right, bindings.left), y: axis(bindings.down, bindings.up) };
  }
  if (actions.includes("action1")) input.action1 = any(bindings.action1);
  if (actions.includes("action2")) input.action2 = any(bindings.action2);
  if (actions.includes("number")) {
    for (let i = keys.length - 1; i >= 0; i--) {
      const m = DIGIT.exec(keys[i]!);
      if (m) {
        input.number = Number(m[1]);
        break;
      }
    }
  }
  return input;
}

export interface KeyboardInput {
  read(): StandardInput;
  dispose(): void;
}

/**
 * window에 키 리스너를 달고, read() 때마다 표준 입력을 계산한다. 창이 포커스를 잃으면 모두 뗀 것으로 본다.
 * 지난 read() 이후 눌렀다 뗀 키는 이번 read()에 한 번 눌린 것으로 포함한다 (짧은 탭이 씹히지 않게)
 */
export function createKeyboardInput(
  actions: readonly InputAction[],
  bindings: KeyBindings = DEFAULT_BINDINGS,
  target: Window = window,
): KeyboardInput {
  const pressed = new Set<string>();
  // 읽기 사이(한 프레임 안)에 눌렀다 뗀 키도 한 번은 눌린 것으로 읽히게 한다
  const tapped = new Set<string>();
  const handled = new Set([...Object.values(bindings).flat()]);

  const onDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    pressed.delete(e.code); // 순서를 맨 뒤로
    pressed.add(e.code);
    tapped.add(e.code);
    // 게임 키가 페이지 스크롤(방향키·스페이스)을 일으키지 않게 한다
    if (handled.has(e.code)) e.preventDefault();
  };
  const onUp = (e: KeyboardEvent) => {
    pressed.delete(e.code);
  };
  const onBlur = () => pressed.clear();

  target.addEventListener("keydown", onDown);
  target.addEventListener("keyup", onUp);
  target.addEventListener("blur", onBlur);

  return {
    read() {
      const keys = tapped.size === 0 ? pressed : new Set([...pressed, ...tapped]);
      tapped.clear();
      return keysToInput(keys, actions, bindings);
    },
    dispose() {
      target.removeEventListener("keydown", onDown);
      target.removeEventListener("keyup", onUp);
      target.removeEventListener("blur", onBlur);
      pressed.clear();
      tapped.clear();
    },
  };
}
