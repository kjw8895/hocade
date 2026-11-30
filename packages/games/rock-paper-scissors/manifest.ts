// 가위바위보 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "rock-paper-scissors",
  // 규칙(손 번호·점수)이 바뀌면 올린다
  version: 1,
  kind: "parallel",
  // 혼자서도 할 수 있다 (1인 경기는 점수 대신 기록을 보여 준다, SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통은 손마다 색이 다르고, 어려움은 세 손이 같은 색 — docs/GAMES.md
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 20,
  // 점수형 공통 규칙: 정답 +1·오답 -1이라 음수가 될 수 있고, 같은 점수는 공동 순위 (SPEC Q45·Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 방향키를 "누르는 순간 한 번"으로 받는다. 터치 손 버튼은 씬이 그린다 (M5-15)
  input: { actions: ["direction"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex"],
  status: "beta",
} as const satisfies GameManifest;

export type RockPaperScissorsDifficulty = (typeof manifest.difficulties)[number];
