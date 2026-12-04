// 만국기 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "flags",
  // 규칙(카드 수·묶음·시간)이 바뀌면 올린다. 2: 외우기 10초(한 장 약 0.67초) → 18초(한 장 1.2초)
  version: 2,
  kind: "board",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통 25장(5×5), 어려움 30장(5×6) — docs/GAMES.md
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  // 외우기 18초(한 장 1.2초 × 5장 × 3번) + 고르기 20초 (rules.ts CONFIGS)
  durationSec: 38,
  // 맞힌 개수가 많은 순, 같으면 먼저 제출한 사람이 위 (SPEC Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  // 카드·제출 버튼을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["memory"],
  status: "beta",
} as const satisfies GameManifest;

export type FlagsDifficulty = (typeof manifest.difficulties)[number];
