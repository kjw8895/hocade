// 다른 색 한 칸 (docs/GAMES.md, SPEC M5-59)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "odd-tile",
  // 규칙(판 수·밝기 차이·감점)이 바뀌면 올린다
  version: 2,
  kind: "board",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 기록을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 30초는 2026-12-01 사용자 결정 (SPEC M5-65, Q95)
  durationSec: 30,
  // 점수(푼 판 수 − 틀린 횟수)가 높은 순, 같으면 그 점수에 먼저 닿은 사람이 위 (2026-12-01 사용자 결정, SPEC M5-65)
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  // 칸을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex"],
  status: "beta",
} as const satisfies GameManifest;

export type OddTileDifficulty = (typeof manifest.difficulties)[number];
