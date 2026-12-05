// 모든 방 모듈(lobby·match·runner)이 받는 공통 객체 (ARCHITECTURE §6.1). 실제 구현은 GameRoom이 만든다
import {
  RankEntrySchema,
  RoomPhaseSchema,
  RoomPlayerSchema,
  RoomSettingsSchema,
  type ErrorCode,
  type GameRegistry,
  type PlayerId,
  type ServerMsg,
} from "@hocade/shared";
import { z } from "zod";
import { ClientInfoSchema, type ClientInfo } from "../device";
import type { MatchLog } from "../matchLog";
import type { Metric } from "../metrics";
import type { TicketIdentity } from "../token";

/** hello 티켓으로 확인된 참가자 신원. client는 접속 요청 User-Agent로 본 기기 (판 기록용, SPEC M7-21) */
export type Player = TicketIdentity & { client?: ClientInfo };

/**
 * 방 상태. 바꿀 때마다 save()로 DO Storage에 저장하고, DO가 다시 시작하면 이 스키마로 검사해 복구한다.
 * 필드를 바꾸면 이전 모양도 읽히게 한다 (배포 전 방이 남아 있다)
 */
export const RoomStateSchema = z.object({
  /** 짧은 방 코드. 첫 접속 때 정해진다 */
  code: z.string().nullable(),
  phase: RoomPhaseSchema,
  /** 첫 입장 전에는 null */
  hostId: z.string().nullable(),
  /** 입장 순서. connected는 지금 연결이 있는지 (끊긴 자리는 30초 재접속 유예) */
  players: z.array(RoomPlayerSchema),
  settings: RoomSettingsSchema,
  /** 첫 입장 때 RoomHub 코드 만료를 풀었는지 (SPEC Q27) */
  activated: z.boolean(),
  /** 강퇴된 playerId. 같은 방에 다시 들어오지 못한다 (이 필드가 없던 저장분은 빈 목록) */
  kicked: z.array(z.string()).default([]),
  /** 지금 페이즈가 끝나는 서버 절대 시각. lobby에서는 null (이 필드가 없던 저장분은 로비라 null) */
  endsAt: z.number().nullable().default(null),
  /**
   * 자리마다 접속 기기·나라 (판 기록 match_players, SPEC M7-21·M7-22). players와 따로 두어 다른 참가자에게 보내지 않는다.
   * 이 필드가 없던 저장분은 빈 값 → 기록에 unknown·XX. 나라가 없던 저장분은 country만 XX
   */
  clients: z.record(z.string(), ClientInfoSchema).default({}),
  /** 진행 중인 경기. lobby에서는 null (room/match.ts) */
  match: z
    .object({
      /** 지금 라운드 번호, 1부터 */
      round: z.number().int().min(1),
      /** 이번 라운드 게임 id와 시드 (카운트다운 시작 때 정해진다) */
      gameId: z.string(),
      seed: z.number().int(),
      /** 이번 경기에서 앞 라운드들과 이번 라운드가 한 게임 id. 무작위가 겹치지 않게 고른다 (SPEC Q14) */
      played: z.array(z.string()).default([]),
      /** 끝난 라운드들의 순위표 (순서대로). 최종 순위를 계산한다 (SPEC Q45) */
      results: z.array(z.array(RankEntrySchema)).default([]),
      /**
       * 이번 라운드 순위표. roundResult에 들어갈 때 정하고 다음 카운트다운에 비운다.
       * 결과·공개 중 재접속한 사람에게 result를 다시 보낸다 (SPEC M5-62, match.resendRound)
       */
      ranking: z.array(RankEntrySchema).default([]),
      /**
       * 이번 라운드의 **원래** 플레이 종료 시각 (카운트다운 마감 + 제한시간, round 메시지의 endsAt).
       * 모두 끝나 마감을 당기면(SPEC M5-69) state.endsAt만 바뀌고 이것은 그대로다 — 플레이 시작 시각과
       * 재접속 때 다시 보내는 round.endsAt이 이것을 기준으로 한다. 이 필드가 없던 저장분은 state.endsAt으로 대신한다
       */
      playEndsAt: z.number().optional(),
      /**
       * 경기를 시작할 때의 인원. 라운드 게임은 이 인원으로 고른다 — 경기 중 인원이 바뀌어도 라운드를
       * 바꾸거나 건너뛰지 않는다 (SPEC Q19, 2026-12-02 사용자 결정). 이 필드가 없던 저장분은 지금 인원으로 대신한다
       */
      playerCount: z.number().int().min(1).optional(),
      /**
       * 이 경기의 판 ID (이용 통계 blob5, SPEC M7-20). 경기를 시작할 때 만들고 라운드마다 이어받는다.
       * 방 코드·사람과 연결되지 않는 무작위 값이다. 이 필드가 없던 저장분은 통계에 빈 값으로 남긴다
       */
      matchId: z.string().optional(),
    })
    .nullable()
    .default(null),
  /** 진행 중인 문제열형 라운드 (room/parallelRound.ts). 그 밖에는 null */
  parallel: z
    .object({
      /** 이 상태를 만든 라운드 번호 (match.round와 같을 때만 쓴다) */
      round: z.number().int().min(1),
      /** 게임에 실제로 쓰는 난이도 */
      difficulty: z.string(),
      /** 플레이 시작 때 자리에 있던 참가자. 순위는 이 사람들로 매긴다 */
      participants: z.array(z.string()),
      /**
       * 참가자별 채점 결과. i번째가 i번 문제의 답 (문제당 한 번, 순서대로, SPEC Q46).
       * value는 게임이 답에서 뽑은 값(10초세기의 브라우저 기록)이라 빠뜨리면 복구 때 사라진다
       */
      answers: z.record(
        z.string(),
        z.array(
          z.object({
            q: z.number().int().min(0),
            correct: z.boolean(),
            atMs: z.number(),
            value: z.number().optional(),
          }),
        ),
      ),
    })
    .nullable()
    .default(null),
  /** 진행 중인 판형 라운드 (room/boardRound.ts). 그 밖에는 null */
  board: z
    .object({
      /** 이 상태를 만든 라운드 번호 (match.round와 같을 때만 쓴다) */
      round: z.number().int().min(1),
      /** 게임에 실제로 쓰는 난이도 */
      difficulty: z.string(),
      /** 플레이 시작 때 자리에 있던 참가자. 순위는 이 사람들로 매긴다 */
      participants: z.array(z.string()),
      /** 참가자별 상태 (게임 rules.move가 만든 JSON 값) */
      plays: z.record(z.string(), z.unknown()),
      /** 참가자별로 받은 수의 개수 = 다음에 받을 q (SPEC Q46) */
      moves: z.record(z.string(), z.number().int().min(0)),
      /**
       * 공유 판 (게임 rules.shared·share가 만든 JSON 값, SPEC M5-85). 공유 판이 없는 게임과 이 필드가 없던 저장분은 없다
       */
      shared: z.unknown().optional(),
    })
    .nullable()
    .default(null),
});
export type RoomState = z.infer<typeof RoomStateSchema>;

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
  /**
   * 로비 선택지·무작위 후보에 쓸 수 있는 게임 (숨김 제외, M5-28). GameRoom이 env로 정해 넣는다.
   * 진행 중 라운드의 게임은 전체 레지스트리에서 찾는다 (match.ts의 registered) — 숨기기 전에
   * 시작된 라운드가 살아야 한다
   */
  readonly games: GameRegistry;
  /** hello를 마친 연결에만 보낸다 (자리가 없는 대기자에게도 간다 — welcome·waiting이 이 경로다) */
  send(to: PlayerId, msg: ServerMsg): void;
  /** 자리가 있는 참가자에게만 보낸다. 경기 중 대기자는 방 상태·경기 내용을 받지 않는다 (SPEC Q7) */
  broadcast(msg: ServerMsg, except?: PlayerId): void;
  /** hello를 마쳤지만 자리가 없는 연결 (경기가 끝나기를 기다리는 사람), 들어온 순서대로 */
  waiting(): Player[];
  /** 지금 살아 있는, hello를 마친 연결의 참가자 (자리가 없는 대기자 포함) */
  live(): ReadonlySet<PlayerId>;
  /** to의 연결에 error를 보내고 닫는다 (정원 초과, 강퇴) */
  reject(to: PlayerId, code: ErrorCode): void;
  /** 마지막 참가자가 빠지면 코드를 해제하고 저장된 방 상태·예약을 모두 지운다 (SPEC Q27) */
  closeRoom(): Promise<void>;
  /** at(서버 절대 시각, ms)에 event를 처리한다. DO alarm 하나를 가장 이른 예약에 맞춘다 */
  schedule(at: number, event: RoomEvent): Promise<void>;
  /** key를 주면 그 예약만, 없으면 kind의 예약을 모두 지운다 */
  cancel(kind: string, key?: string): Promise<void>;
  save(): Promise<void>;
  /** 이용 통계 한 줄 (SPEC M7-2, `metrics.ts`). 실패해도 던지지 않고 기다리지 않는다 */
  metric(m: Metric): void;
  /** D1 판 기록 (SPEC M7-21, `matchLog.ts`). 순서대로 보내고 기다리지 않으며, 실패해도 경기는 진행한다 */
  readonly matchLog: MatchLog;
}
