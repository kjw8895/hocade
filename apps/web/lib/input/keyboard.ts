// 키보드 → 표준 입력 (ARCHITECTURE §11.3). 매핑은 순수 함수(keysToInput)로 두고,
// DOM 이벤트 처리(createKeyboardInput)는 눌린 키 목록만 관리한다.
import type { Dir, InputAction, NumberKey, StandardInput } from "@hocade/shared";

/** KeyboardEvent.code 기준 키 배치. 화면에서 바꾸는 키 재설정은 두지 않는다 (ADR-43) — 다른 배치는 이 값을 바꿔 넘긴다 */
export interface KeyBindings {
  left: readonly string[];
  right: readonly string[];
  up: readonly string[];
  down: readonly string[];
  action1: readonly string[];
  action2: readonly string[];
  /** number 액션의 제출 (에지) */
  submit: readonly string[];
  /** number 액션의 지우기 (에지) */
  back: readonly string[];
}

export const DEFAULT_BINDINGS: KeyBindings = {
  left: ["ArrowLeft", "KeyA"],
  right: ["ArrowRight", "KeyD"],
  up: ["ArrowUp", "KeyW"],
  down: ["ArrowDown", "KeyS"],
  action1: ["Space", "KeyJ"],
  action2: ["KeyK", "ShiftLeft"],
  submit: ["Enter", "NumpadEnter"],
  back: ["Backspace", "Delete"],
};

const DIGIT = /^(?:Digit|Numpad)([0-9])$/;

/** 한 번 읽는 사이에 쌓아 둘 keydown 수 상한 */
const MAX_DOWNS = 32;

/**
 * 눌린 키(먼저 누른 순서) → 표준 입력. actions에 선언된 액션만 채운다.
 * move는 화면 좌표 기준(x 오른쪽 +, y 아래 +)이고 축마다 -1·0·1.
 * 반대 방향을 함께 누르면 **나중에 누른 쪽**으로 간다 (→ 누른 채 ← 누르면 왼쪽). 방향을 바꿀 때 멈추지 않게 한다.
 *
 * number 액션은 두 가지를 함께 낸다.
 * - `number`: 지금 눌려 있는 숫자 키 중 가장 나중에 누른 것 (상태)
 * - `keys`: downs(지난 읽기 이후 새로 눌린 키를 누른 순서대로)에서 뽑은 에지 목록.
 *   pressed는 Set이라 같은 키를 연달아 누르면 합쳐지므로 "77"은 downs로만 복원된다.
 *   순서를 지켜야 한 번 읽는 사이에 들어온 "7 제출 8 제출"이 뭉개지지 않는다
 *
 * direction 액션은 `dirs`(에지)만 낸다. move와 달리 누르고 있어도 한 번만 들어온다.
 * 같은 방향을 연달아 누른 것도 downs로만 복원되므로 keys와 같은 방식을 쓴다
 */
export function keysToInput(
  pressed: Iterable<string>,
  actions: readonly InputAction[],
  bindings: KeyBindings = DEFAULT_BINDINGS,
  downs: readonly string[] = [],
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
  if (actions.includes("direction")) {
    const dirs: Dir[] = [];
    for (const code of downs) {
      if (bindings.left.includes(code)) dirs.push("left");
      else if (bindings.right.includes(code)) dirs.push("right");
      else if (bindings.up.includes(code)) dirs.push("up");
      else if (bindings.down.includes(code)) dirs.push("down");
    }
    input.dirs = dirs;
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
    const edges: NumberKey[] = [];
    for (const code of downs) {
      const m = DIGIT.exec(code);
      if (m) edges.push({ t: "digit", d: Number(m[1]) });
      else if (bindings.submit.includes(code)) edges.push({ t: "submit" });
      else if (bindings.back.includes(code)) edges.push({ t: "back" });
    }
    input.keys = edges;
  }
  return input;
}

export interface KeyboardInput {
  read(): StandardInput;
  dispose(): void;
}

/**
 * window에 키 리스너를 달고, read() 때마다 표준 입력을 계산한다. 창이 포커스를 잃으면 모두 뗀 것으로 본다.
 * 지난 read() 이후 눌렀다 뗀 키는 이번 read()에 한 번 눌린 것으로 포함한다 (짧은 탭이 씹히지 않게).
 * action1을 선언했으면 지난 read() 이후 처음 누른 순간의 이벤트 시각을 action1At으로 낸다 (에지, 반복 키 제외)
 */
export function createKeyboardInput(
  actions: readonly InputAction[],
  bindings: KeyBindings = DEFAULT_BINDINGS,
  target: Window = window,
): KeyboardInput {
  const pressed = new Set<string>();
  // 읽기 사이(한 프레임 안)에 눌렀다 뗀 키도 한 번은 눌린 것으로 읽히게 한다
  const tapped = new Set<string>();
  // 지난 읽기 이후 새로 눌린 키를 누른 순서 그대로. Set과 달리 같은 키 연속을 보존한다 (keysToInput의 digits)
  const downs: string[] = [];
  // 지난 읽기 이후 action1을 처음 누른 순간 (DOM 이벤트 시각, performance.now 기준). 프레임과 상관없는 시각이 필요한 게임용
  let action1At: number | undefined;
  const wantsAction1At = actions.includes("action1");
  const handled = new Set([...Object.values(bindings).flat()]);

  const onDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    if (wantsAction1At && action1At === undefined && bindings.action1.includes(e.code)) {
      action1At = e.timeStamp;
    }
    pressed.delete(e.code); // 순서를 맨 뒤로
    pressed.add(e.code);
    tapped.add(e.code);
    // 아무도 읽지 않는 동안 끝없이 늘지 않게 막는다 (한 프레임에 이만큼 누를 일은 없다)
    if (downs.length < MAX_DOWNS) downs.push(e.code);
    // 게임 키가 페이지 스크롤(방향키·스페이스)이나 뒤로가기(백스페이스)를 일으키지 않게 한다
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
      const input = keysToInput(keys, actions, bindings, downs);
      downs.length = 0;
      if (action1At !== undefined) input.action1At = action1At;
      action1At = undefined;
      return input;
    },
    dispose() {
      target.removeEventListener("keydown", onDown);
      target.removeEventListener("keyup", onUp);
      target.removeEventListener("blur", onBlur);
      pressed.clear();
      tapped.clear();
      downs.length = 0;
      action1At = undefined;
    },
  };
}
