// 경기 진행과 라운드 형태별 실행기 (ARCHITECTURE §6.1). 상태 머신·라운드 전환은 M3-1에서 채운다
import type { ClientMsg, GameKind, GameModule, RankEntry } from "@hocade/shared";
import type { EventHandler, Player, RoomContext } from "./context";
import { parallelRound } from "./parallelRound";
import { realtimeRound } from "./realtimeRound";

/** 경기 중 라운드 runner로 가는 메시지 */
export type MatchMsg = Extract<ClientMsg, { t: "answer" | "input" }>;

/** 라운드 형태별 실행기. 시간이 걸리는 일은 ctx.schedule로 예약한다 */
export interface RoundRunner {
  start(ctx: RoomContext, game: GameModule, seed: number): void | Promise<void>;
  onMessage(ctx: RoomContext, player: Player, msg: MatchMsg): void | Promise<void>;
  onDisconnect(ctx: RoomContext, player: Player): void | Promise<void>;
  end(ctx: RoomContext): RankEntry[];
}

/** A형/B형 분기는 이 한 곳뿐이다. 팀전·턴제가 생기면 runner 파일을 더한다 */
export const runners: Record<GameKind, RoundRunner> = {
  parallel: parallelRound,
  realtime: realtimeRound,
};

/** answer·input을 진행 중인 라운드의 runner로 넘긴다. 라운드 진행(M3-1) 전에는 받을 라운드가 없어 무시한다 */
export const handle: (
  ctx: RoomContext,
  player: Player,
  msg: MatchMsg,
) => void | Promise<void> = () => {};

/** 경기가 거는 예약의 처리 함수 (kind → 함수). M3-1에서 라운드 전환을 더한다 */
export const events: Record<string, EventHandler> = {};
