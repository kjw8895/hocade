// 문제 풀이형 답안 묶음 저장 (SPEC Q48, ADR-13). parallelRound·boardRound가 같이 쓴다.
// 답안은 메모리에 바로 반영하고 Storage에는 이 간격으로 묶어 저장한다. 저장을 기다리는 타이머가 있는 동안
// DO는 Hibernation에 들지 않으므로, 잃을 수 있는 것은 배포·장애로 끊긴 순간의 이 시간만큼뿐이다
import type { RoomContext } from "./context";

export const ANSWER_SAVE_DELAY_MS = 2_000;

const pendingSaves = new WeakMap<RoomContext, ReturnType<typeof setTimeout>>();

/**
 * 저장을 기다리는 타이머가 없으면 하나 건다.
 * 그 사이 라운드가 끝나거나 방이 정리됐으면(stillCurrent가 거짓) 저장하지 않는다
 */
export function saveSoon(ctx: RoomContext, stillCurrent: () => boolean): void {
  if (pendingSaves.has(ctx)) return;
  const timer = setTimeout(() => {
    pendingSaves.delete(ctx);
    if (ctx.state.phase !== "playing" || !stillCurrent()) return;
    ctx.save().catch((err: unknown) => console.error("answer save failed", err));
  }, ANSWER_SAVE_DELAY_MS);
  pendingSaves.set(ctx, timer);
}

/** 기다리던 저장 취소 (라운드 시작·끝: match가 결과와 함께 저장한다) */
export function cancelSave(ctx: RoomContext): void {
  clearTimeout(pendingSaves.get(ctx));
  pendingSaves.delete(ctx);
}
