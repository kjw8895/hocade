// 모든 방 모듈(lobby·match·runner)이 받는 공통 객체 (ARCHITECTURE §6.1). 실제 구현은 GameRoom이 만든다
import type { PlayerId, ServerMsg } from "@hocade/shared";
import type { TicketIdentity } from "../token";

/** hello 티켓으로 확인된 참가자 신원 */
export type Player = TicketIdentity;

/** 방 상태. save()로 DO Storage에 저장하고, DO가 다시 시작하면 복구한다. 로비(M2-8)·경기(M3-1)가 필드를 더한다 */
export interface RoomState {
  /** 짧은 방 코드. 첫 접속 때 정해진다 */
  code: string | null;
}

/**
 * 예약 (ARCHITECTURE §6.1, ADR-12). 함수가 아니라 데이터로 Storage에 저장해 Hibernation·배포 뒤에도 남고,
 * 시각이 되면 GameRoom.alarm이 kind에 맞는 처리 함수(EventHandler)를 부른다.
 * kind·key가 같은 예약을 다시 걸면 바꿔 쓴다 (예: 재접속 유예는 key = playerId)
 */
export interface RoomEvent {
  kind: string;
  key?: string;
  data?: unknown;
}

/**
 * 예약 처리 함수. 알람은 조금 늦게, 또는 두 번 올 수 있고, 저장된 data는 이전 배포의 코드가 만든 것일 수 있다.
 * 그래서 data를 zod로 검사하고, 지금 상태와 맞는지(이미 재접속했는지, 이미 끝난 라운드인지) 확인한 뒤에만 바꾼다
 */
export type EventHandler = (ctx: RoomContext, data: unknown) => void | Promise<void>;

export interface RoomContext {
  readonly state: RoomState;
  /** hello를 마친 연결에만 보낸다 */
  send(to: PlayerId, msg: ServerMsg): void;
  broadcast(msg: ServerMsg, except?: PlayerId): void;
  /** at(서버 절대 시각, ms)에 event를 처리한다. DO alarm 하나를 가장 이른 예약에 맞춘다 */
  schedule(at: number, event: RoomEvent): Promise<void>;
  /** key를 주면 그 예약만, 없으면 kind의 예약을 모두 지운다 */
  cancel(kind: string, key?: string): Promise<void>;
  save(): Promise<void>;
}
