// 큐브세기 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "cube-count",
  // 규칙(격자·높이·개수 범위·보임 판정)이 바뀌면 올린다
  version: 1,
  kind: "parallel",
  // 혼자서도 할 수 있다 (1인 경기는 점수 대신 기록을 보여 준다, SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통은 3×3 격자·4~9개, 어려움은 4×4 격자·10~18개 — docs/GAMES.md
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 30,
  // 점수형 공통 규칙: 정답 +1·오답 -1이라 음수가 될 수 있고, 같은 점수는 공동 순위 (SPEC Q45·Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 숫자 키 + Enter·Backspace. 터치 숫자패드는 씬이 그린다 (../_ui/numpad.ts)
  input: { actions: ["number"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["puzzle"],
  status: "beta",
} as const satisfies GameManifest;

export type CubeCountDifficulty = (typeof manifest.difficulties)[number];
