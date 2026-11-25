import type { RoundRunner } from "./match";

/** B형 라운드: 틱 루프, 입력 저장, 스냅샷 전송. 빈 구현이며 M4-1에서 채운다 */
export const realtimeRound: RoundRunner = {
  start() {},
  onMessage() {},
  onDisconnect() {},
  end: () => [],
};
