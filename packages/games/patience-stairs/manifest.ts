// 인내의 계단 (docs/GAMES.md, SPEC M5-29~31, Q70·Q72)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "patience-stairs",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 11,
  kind: "lane",
  // 혼자면 꼭대기까지 걸린 시간을 보여 준다
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q72)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 60,
  // 꼭대기에 먼저 닿은 순(ms), 같은 틱이면 공동. 못 오른 사람은 공동 꼴찌 (rankByFinish, Q70)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // action1 = 점프
  input: { actions: ["move", "action1"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  // 게임 걸음 60Hz, 스냅샷·입력 메시지 20Hz (메시지 하나에 걸음 3개). 걸음을 50ms로 두면 화면 프레임과 따로 도는
  // 걸음이 모바일에서 멈췄다 튀고 입력이 최대 50ms 늦는다 (SPEC M5-52, ADR-35)
  tickRate: 60,
  snapshotRate: 20,
  tags: ["race", "action"],
  status: "beta",
} as const satisfies GameManifest;
