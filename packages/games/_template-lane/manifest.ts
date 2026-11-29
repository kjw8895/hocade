// template-lane — `pnpm new:game --kind lane`이 만든 사람마다 진행 게임 뼈대 (docs/GAMES.md에 규칙 절을 먼저 쓴다)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "template-lane",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 1,
  kind: "lane",
  players: { min: 1, max: 12 },
  // 난이도가 하나면 방 설정을 무시한다 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 30,
  // 먼저 끝낸 순(ms), 같으면 공동 순위. 못 끝낸 사람은 공동 꼴찌 (rankByFinish)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 버튼이 필요하면 "action1"을 더한다 (터치 버튼은 자동 배치)
  input: { actions: ["move"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tickRate: 20,
  tags: [],
  // 공개 전까지 hidden. 다 만들면 beta
  status: "hidden",
} as const satisfies GameManifest;
