// 달리기 (docs/GAMES.md "달리기", SPEC M5-108·M5-109, Q142)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "sprint",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 1,
  kind: "lane",
  // 혼자면 도착까지 걸린 시간을 보여 준다. 2명·1명으로 줄어도 그대로 진행한다 (SPEC Q19)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (2026-12-14 사용자 결정)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 30,
  // 모두 도착하면 2초 동안 도착 장면을 보여 준 뒤 끝난다 (Q142)
  allDoneEndSec: 2,
  // 먼저 도착한 순(ms), 같은 걸음이면 공동. 못 들어온 사람은 그 뒤에 간 거리 순 (rules.ranking, Q142)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // action1 = 연타. 이동은 없다. 터치는 A 버튼 하나를 아래 가운데에 크게 (조이스틱 없음, 2026-12-14 사용자 결정)
  input: { actions: ["action1"], touchButton: "center" },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  // 게임 걸음 60Hz, 스냅샷·입력 메시지 20Hz (메시지 하나에 걸음 3개) — SPEC M5-52
  tickRate: 60,
  snapshotRate: 20,
  tags: ["race", "action"],
} as const satisfies GameManifest;
