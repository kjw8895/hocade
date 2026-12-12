// 폭탄 돌리기: 남은 시간을 가린 뒤 폭탄 반짝임 (SPEC Q137). 씬이 그리기에만 쓰고 판정에는 쓰지 않는다.
// 걸음으로 세므로 화면마다 같은 걸음에 같은 상태다. Phaser 없이 테스트하려고 씬에서 뺐다
import { BOMB, STEP_MS } from "./rules";

/** 남은 시간을 가린 뒤 폭탄 반짝임: 초당 startHz번에서 0초에 endHz번까지 고르게 빨라진다. 켜질 때 scale배 */
export const BLINK = { startHz: 2, endHz: 6, scale: 1.15 };

/**
 * 반짝임이 켜졌나. 남은 걸음이 가림 시각(10초) 이하일 때만, 빨라지는 빠르기를 쌓은 위상으로 정한다
 * (빠르기만 바꾸면 바뀌는 순간 깜빡임이 튄다). 가린 뒤 흐른 초 e에서 위상 = startHz·e + (endHz − startHz)·e² / (2·가림 초)
 */
export function blinkOn(leftSteps: number): boolean {
  if (leftSteps > BOMB.hideSteps) return false;
  const hideSec = (BOMB.hideSteps * STEP_MS) / 1000;
  const e = ((BOMB.hideSteps - leftSteps) * STEP_MS) / 1000;
  const phase = BLINK.startHz * e + ((BLINK.endHz - BLINK.startHz) * e * e) / (2 * hideSec);
  return phase - Math.floor(phase) < 0.5;
}
