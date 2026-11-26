// 키보드·터치 입력 합치기: 이동은 터치 조이스틱이 움직이면 터치, 아니면 키보드. 버튼은 둘 중 하나라도 눌리면 눌림
import type { StandardInput } from "@hocade/shared";

export function mergeInputs(keyboard: StandardInput, touch: StandardInput): StandardInput {
  // keys·dirs(에지)는 합치지 않는다: 숫자패드·방향 버튼은 터치 레이어가 아니라 씬이 직접 다루므로
  // 터치 쪽에는 애초에 생기지 않는다 (lib/input/touch.ts touchLayout)
  const out: StandardInput = { ...keyboard };
  const tm = touch.move;
  if (tm && (tm.x !== 0 || tm.y !== 0)) out.move = { ...tm };
  if (touch.action1) out.action1 = true;
  if (touch.action2) out.action2 = true;
  return out;
}
