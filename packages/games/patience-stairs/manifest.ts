// 인내의 계단 (docs/GAMES.md, SPEC M5-29~31, Q70·Q72)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "patience-stairs",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 10,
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
  tickRate: 20,
  tags: ["race", "action"],
  status: "beta",
} as const satisfies GameManifest;
