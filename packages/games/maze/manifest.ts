// 미로탈출 (docs/GAMES.md "미로탈출", SPEC M5-49~51, Q79)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "maze",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 1,
  kind: "lane",
  // 혼자면 도착까지 걸린 시간을 보여 준다
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q79)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 60,
  // 도착점에 먼저 닿은 순(ms), 같은 걸음이면 공동. 못 닿은 사람은 공동 꼴찌 (rankByFinish)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // action1 = 벽 부수기
  input: { actions: ["move", "action1"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  // 걸음 60Hz, 스냅샷·입력 메시지 20Hz (인내의 계단과 같다 — SPEC Q79, ADR-35)
  tickRate: 60,
  snapshotRate: 20,
  tags: ["race", "puzzle"],
  status: "beta",
} as const satisfies GameManifest;
