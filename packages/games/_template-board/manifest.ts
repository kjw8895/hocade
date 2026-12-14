// template-board — `pnpm new:game --kind board`이 만든 판형 게임 뼈대 (docs/GAMES.md에 규칙 절을 먼저 쓴다)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "template-board",
  // 규칙이 바뀌면 올린다
  version: 1,
  kind: "board",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 문제 풀이형 공통: 보통·어려움 2단계
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 15,
  // 맞힌 수가 많은 순, 같으면 먼저 제출한 사람이 위 (SPEC Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "earliest" },
  // 캔버스 안 카드·버튼을 누른다 (터치 UI 자동 배치 없음)
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: [],
  // 할 수 있는 곳. 없으면 방 경기만. 오늘의 도전에도 넣으려면 ["room", "daily"]
  // (판형·1명 가능·very-hard·시간 채점·done 훅, packages/games/daily.test.ts)
  // modes: ["room", "daily"],
} as const satisfies GameManifest;

export type TemplateBoardDifficulty = (typeof manifest.difficulties)[number];
