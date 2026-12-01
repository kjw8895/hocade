// 터치 → 표준 입력 (ARCHITECTURE §11.3). 계산은 순수 함수로 두고, 화면 요소는 components/TouchControls가 그린다.
import type { InputAction, StandardInput } from "@hocade/shared";

/** 조이스틱 중심에서 이 비율 안쪽은 정지로 본다 */
export const DEAD_ZONE = 0.15;

/**
 * 달리기: 조이스틱을 반지름의 이 배율보다 멀리 밀면 켜지고, RUN_OFF 아래로 당기면 꺼진다 (SPEC Q64).
 * 켜짐·꺼짐을 벌려 둔 것은 경계에서 손가락이 떨릴 때 달리기가 깜빡이지 않게 하기 위해서다.
 *
 * 키보드는 이동 2연타로 판단한다(lib/input/run.ts). 터치에서 2연타를 하려면 엄지를 데드존
 * (반지름의 15% = 중심 6px)까지 되돌렸다 다시 밀어야 해서 모바일에서 쓰기 어려웠다 (M4-17).
 */
export const RUN_AT = 1.25;
export const RUN_OFF = 1.05;

/**
 * 조이스틱 누른 점 → move 벡터. 화면 좌표 기준(x 오른쪽 +, y 아래 +).
 * 반지름 밖으로 끌면 길이 1로 자르고, 데드존 안쪽은 0.
 */
export function joystickVector(
  origin: { x: number; y: number },
  point: { x: number; y: number },
  radius: number,
): { x: number; y: number } {
  const dx = (point.x - origin.x) / radius;
  const dy = (point.y - origin.y) / radius;
  const len = Math.hypot(dx, dy);
  if (len < DEAD_ZONE) return { x: 0, y: 0 };
  const scale = len > 1 ? 1 / len : 1;
  return { x: round(dx * scale), y: round(dy * scale) };
}

const round = (n: number) => Math.round(n * 1000) / 1000 + 0; // -0 → 0

/**
 * 조이스틱 중심에서 떨어진 거리 (반지름 기준 배율). joystickVector와 달리 1로 자르지 않으므로
 * "링 밖까지 더 밀었는지"(달리기)를 알 수 있다.
 */
export function joystickMag(
  origin: { x: number; y: number },
  point: { x: number; y: number },
  radius: number,
): number {
  return Math.hypot((point.x - origin.x) / radius, (point.y - origin.y) / radius);
}

export interface TouchLayout {
  joystick: boolean;
  buttons: ("action1" | "action2")[];
  /** 조이스틱을 바깥까지 밀면 달리기 (버튼은 생기지 않는다) */
  run: boolean;
}

/**
 * 매니페스트 input.actions → 터치 UI 배치. move면 왼쪽 조이스틱, action1·action2는 오른쪽 버튼.
 * number·direction에는 아무것도 배치하지 않는다 — 숫자패드·방향 버튼은 게임 씬이 캔버스 안에
 * 직접 그린다 (구구단의 숫자패드, 편 가르기의 방향 버튼).
 * buttons가 false(manifest.input.touchButtons: false)면 action1·action2 버튼도 그리지 않는다 —
 * 키보드로만 쓰고 터치는 씬이 직접 버튼을 그리는 게임 (눈치 숫자의 가리기)
 */
export function touchLayout(actions: readonly InputAction[], buttons = true): TouchLayout {
  return {
    joystick: actions.includes("move"),
    buttons: buttons ? (["action1", "action2"] as const).filter((a) => actions.includes(a)) : [],
    run: actions.includes("run"),
  };
}

/** TouchControls가 프레임마다 갱신하는 값 (React state가 아니라 이 객체를 직접 바꾼다) */
export interface TouchState {
  move: { x: number; y: number };
  /** 조이스틱을 RUN_AT보다 멀리 밀고 있는가 (TouchControls가 히스테리시스로 갱신한다) */
  run: boolean;
  action1: boolean;
  /**
   * 지난 읽기 이후 action1 버튼을 처음 누른 순간 (pointerdown의 timeStamp, performance.now 기준).
   * createGameInput이 읽고 비운다 (에지)
   */
  action1At: number | null;
  action2: boolean;
  /**
   * 지난 읽기 이후 버튼을 누른 적이 있는가 (에지). 읽기 사이(한 프레임 안)에 눌렀다 뗀 짧은 탭도 한 번은 눌린 것으로
   * 읽히게 한다 — 키보드의 tapped와 같다 (SPEC M5-53). 읽은 쪽이 clearTouchEdges로 비운다
   */
  tapped: { action1: boolean; action2: boolean };
  /** 버튼 쿨타임 남은 비율 (1 = 방금 사용, 0 = 사용 가능). 게임 씬이 GameSceneContext.hud로 적고 버튼이 읽어 그린다 */
  cooldown: { action1: number; action2: number };
}

export const createTouchState = (): TouchState => ({
  move: { x: 0, y: 0 },
  run: false,
  action1: false,
  action1At: null,
  action2: false,
  tapped: { action1: false, action2: false },
  cooldown: { action1: 0, action2: 0 },
});

/** 한 번 읽으면 비우는 값(누른 시각, 짧은 탭)을 비운다. touchToInput으로 읽은 쪽이 부른다 */
export function clearTouchEdges(state: TouchState): void {
  state.action1At = null;
  state.tapped.action1 = false;
  state.tapped.action2 = false;
}

export function touchToInput(state: TouchState, actions: readonly InputAction[]): StandardInput {
  const input: StandardInput = {};
  if (actions.includes("move")) input.move = { ...state.move };
  if (actions.includes("run")) input.run = state.run;
  if (actions.includes("action1")) {
    input.action1 = state.action1 || state.tapped.action1;
    if (state.action1At !== null) input.action1At = state.action1At;
  }
  if (actions.includes("action2")) input.action2 = state.action2 || state.tapped.action2;
  return input;
}
