// 구구단 게임 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "gugudan",
  // 규칙(문제 범위·점수)이 바뀌면 올린다
  version: 1,
  kind: "parallel",
  // 혼자서도 풀 수 있다 (1인 경기는 점수 대신 기록을 보여 준다, SPEC Q17)
  players: { min: 1, max: 12 },
  // 쉬움은 두지 않는다: 보통 1~9단, 어려움 1~15단 (docs/GAMES.md)
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 20,
  // 정답 +1, 오답 -1이라 점수는 음수가 될 수 있다. 구구단은 tieBreak이 shared라 같은 점수면 공동 순위 (SPEC Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  input: { actions: ["number"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["quiz", "calc"],
  status: "beta",
} as const satisfies GameManifest;

export type GugudanDifficulty = (typeof manifest.difficulties)[number];
