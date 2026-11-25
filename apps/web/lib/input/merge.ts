// 키보드·터치 입력 합치기: 이동은 터치 조이스틱이 움직이면 터치, 아니면 키보드. 버튼은 둘 중 하나라도 눌리면 눌림
import type { StandardInput } from "@hocade/shared";

export function mergeInputs(keyboard: StandardInput, touch: StandardInput): StandardInput {
  const out: StandardInput = { ...keyboard };
  const tm = touch.move;
  if (tm && (tm.x !== 0 || tm.y !== 0)) out.move = { ...tm };
  if (touch.action1) out.action1 = true;
  if (touch.action2) out.action2 = true;
  return out;
}
