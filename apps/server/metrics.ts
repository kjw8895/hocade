// 이용 통계 (SPEC M7-2, INFRA §7). Workers Analytics Engine에 사건 하나마다 한 줄을 쓴다.
// 사람을 특정할 수 있는 값(게스트 ID, IP, 닉네임, 방 코드)은 넣지 않는다 (개인정보처리방침 1절).
// 칸 배치는 INFRA §7 "이용 통계 데이터셋" 표와 같아야 한다 — 쿼리가 칸 번호(blob2, double1)로 읽는다.
// 판 ID(matchId)는 사건마다 늘 blob5다. 한 경기의 사건을 묶어 볼 수 있다 (SPEC M7-20). 판이 없으면 ""
import type { Locale, RoomPhase } from "@hocade/shared";

/** 자리가 빠진 이유 (room/lobby.ts removeSeat) */
export type LeaveReason = "grace" | "kick" | "leave";

export type Metric =
  /** 방 만들기 성공 (index.ts). 언어를 판단할 수 없으면 "unknown", colo는 방장이 들어온 엣지 (모르면 "", SPEC M7-25) */
  | { event: "room_create"; country: string; lang: Locale | "unknown"; colo: string }
  /**
   * 방장이 경기를 시작함 (room/match.ts control). colos는 자리 있는 사람들이 들어온 엣지 종류를 정렬해 ","로 이은 것
   * (예: "HKG,LAX". 모르는 엣지는 뺀다, SPEC M7-25)
   */
  | { event: "match_start"; players: number; rounds: number; matchId: string; colos: string }
  /** 라운드 결과에 들어감. players는 순위표 인원 (room/match.ts enterRoundResult) */
  | {
      event: "round_end";
      gameId: string;
      difficulty: string;
      players: number;
      round: number;
      matchId: string;
    }
  /** 최종 결과에 들어감. rounds는 순위가 있는 라운드 수 (room/match.ts enterFinal) */
  | { event: "match_end"; players: number; rounds: number; matchId: string }
  /** 자리가 빠짐. 로비면 gameId ""·round 0·matchId "" (room/lobby.ts removeSeat) */
  | {
      event: "seat_left";
      phase: RoomPhase;
      reason: LeaveReason;
      gameId: string;
      round: number;
      matchId: string;
    };

/** 엣지 목록 → match_start colos: 모르는 엣지("")를 빼고 중복 없이 정렬해 ","로 잇는다 (SPEC M7-25) */
export function coloKinds(colos: readonly string[]): string {
  return [...new Set(colos.filter((c) => c !== ""))].sort().join(",");
}

/**
 * Metric → Analytics Engine 한 줄. index1과 blob1은 사건 이름, 나머지 칸은 사건마다 뜻이 다르다.
 * doubles의 첫 칸은 늘 인원이나 1(개수)이라 `SUM(_sample_interval * double1)` 같은 집계가 사건마다 통한다
 */
export function toDataPoint(m: Metric): AnalyticsEngineDataPoint {
  switch (m.event) {
    case "room_create":
      return { indexes: [m.event], blobs: [m.event, m.country, m.lang, m.colo], doubles: [1] };
    case "match_start":
      return {
        indexes: [m.event],
        blobs: [m.event, m.colos, "", "", m.matchId],
        doubles: [m.players, m.rounds],
      };
    case "match_end":
      return {
        indexes: [m.event],
        blobs: [m.event, "", "", "", m.matchId],
        doubles: [m.players, m.rounds],
      };
    case "round_end":
      return {
        indexes: [m.event],
        blobs: [m.event, m.gameId, m.difficulty, "", m.matchId],
        doubles: [m.players, m.round],
      };
    case "seat_left":
      return {
        indexes: [m.event],
        blobs: [m.event, m.phase, m.reason, m.gameId, m.matchId],
        doubles: [1, m.round],
      };
  }
}

/**
 * 한 줄 쓴다. 통계는 게임 진행보다 덜 중요하므로 바인딩이 없거나(테스트) 쓰기가 실패해도 던지지 않는다.
 * writeDataPoint는 기다리지 않는 호출이라 응답·방 진행을 늦추지 않는다
 */
export function writeMetric(dataset: AnalyticsEngineDataset | undefined, m: Metric): void {
  try {
    dataset?.writeDataPoint(toDataPoint(m));
  } catch {
    // 통계 실패는 무시한다
  }
}
