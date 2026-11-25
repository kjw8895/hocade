// 입장·퇴장·강퇴·설정(정원 포함), 방장 위임, 재접속 유예, 이모지 (ARCHITECTURE §6.1). M2-8·M2-9·M2-13에서 채운다
import type { ClientMsg } from "@hocade/shared";
import type { EventHandler, Player, RoomContext } from "./context";

/** 로비 모듈이 받는 메시지 */
export type LobbyMsg = Extract<
  ClientMsg,
  { t: "settings" | "start" | "kick" | "rematch" | "react" }
>;

/** hello 티켓이 확인된 연결. 자리 배정·welcome 전송은 M2-8 */
export const join: (ctx: RoomContext, player: Player) => void | Promise<void> = () => {};

/** 확인된 연결이 끊김. 재접속 유예는 M2-9 */
export const disconnect: (ctx: RoomContext, player: Player) => void | Promise<void> = () => {};

export const handle: (
  ctx: RoomContext,
  player: Player,
  msg: LobbyMsg,
) => void | Promise<void> = () => {};

/** 로비가 거는 예약의 처리 함수 (kind → 함수). M2-9에서 재접속 유예 만료를 더한다 */
export const events: Record<string, EventHandler> = {};
