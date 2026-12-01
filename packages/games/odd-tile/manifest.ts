// 다른 색 한 칸 (docs/GAMES.md, SPEC M5-59)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "odd-tile",
  // 규칙(판 수·밝기 차이·감점)이 바뀌면 올린다
  version: 1,
  kind: "board",
  // A형 공통: 1~12명. 혼자면 순위 대신 자기 기록을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 임시값 (SPEC Q95)
  durationSec: 40,
  // 기록(다 푼 시각 + 감점)이 작은 순, 같으면 같은 순위. 다 못 푼 사람은 rules.result가 뒤로 보낸다
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 칸을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex"],
  status: "beta",
} as const satisfies GameManifest;

export type OddTileDifficulty = (typeof manifest.difficulties)[number];
