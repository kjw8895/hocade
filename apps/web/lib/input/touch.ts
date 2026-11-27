// 터치 → 표준 입력 (ARCHITECTURE §11.3). 계산은 순수 함수로 두고, 화면 요소는 components/TouchControls가 그린다.
import type { InputAction, StandardInput } from "@hocade/shared";

/** 조이스틱 중심에서 이 비율 안쪽은 정지로 본다 */
export const DEAD_ZONE = 0.15;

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

export interface TouchLayout {
  joystick: boolean;
  buttons: ("action1" | "action2")[];
}

/**
 * 매니페스트 input.actions → 터치 UI 배치. move면 왼쪽 조이스틱, action1·action2는 오른쪽 버튼.
 * number·direction에는 아무것도 배치하지 않는다 — 숫자패드·방향 버튼은 게임 씬이 캔버스 안에
 * 직접 그린다 (구구단의 숫자패드, 편 가르기의 방향 버튼).
 */
export function touchLayout(actions: readonly InputAction[]): TouchLayout {
  return {
    joystick: actions.includes("move"),
    buttons: (["action1", "action2"] as const).filter((a) => actions.includes(a)),
  };
}

/** TouchControls가 프레임마다 갱신하는 값 (React state가 아니라 이 객체를 직접 바꾼다) */
export interface TouchState {
  move: { x: number; y: number };
  action1: boolean;
  /**
   * 지난 읽기 이후 action1 버튼을 처음 누른 순간 (pointerdown의 timeStamp, performance.now 기준).
   * createGameInput이 읽고 비운다 (에지)
   */
  action1At: number | null;
  action2: boolean;
  /** 버튼 쿨타임 남은 비율 (1 = 방금 사용, 0 = 사용 가능). 게임 씬이 GameSceneContext.hud로 적고 버튼이 읽어 그린다 */
  cooldown: { action1: number; action2: number };
}

export const createTouchState = (): TouchState => ({
  move: { x: 0, y: 0 },
  action1: false,
  action1At: null,
  action2: false,
  cooldown: { action1: 0, action2: 0 },
});

export function touchToInput(state: TouchState, actions: readonly InputAction[]): StandardInput {
  const input: StandardInput = {};
  if (actions.includes("move")) input.move = { ...state.move };
  if (actions.includes("action1")) {
    input.action1 = state.action1;
    if (state.action1At !== null) input.action1At = state.action1At;
  }
  if (actions.includes("action2")) input.action2 = state.action2;
  return input;
}
