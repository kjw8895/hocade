import type { RoundRunner } from "./match";

/** A형 라운드: 시드 배포, 답안 채점, 시간 종료. 빈 구현이며 M3-4에서 채운다 */
export const parallelRound: RoundRunner = {
  start() {},
  onMessage() {},
  onDisconnect() {},
  end: () => [],
};
