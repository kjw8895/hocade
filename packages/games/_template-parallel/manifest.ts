// template-parallel — `pnpm new:game`이 만든 문제열형 게임 뼈대 (docs/GAMES.md에 규칙 절을 먼저 쓴다)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "template-parallel",
  // 규칙이 바뀌면 올린다
  version: 1,
  kind: "parallel",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 문제 풀이형 공통: 보통·어려움 2단계
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 20,
  // 점수형 공통 규칙: 정답 +1·오답 -1, 같은 점수는 공동 순위 (SPEC Q45·Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 숫자 입력은 공용 숫자패드(../_ui/numpad.ts). 방향 입력이면 "direction" (편 가르기 참고)
  input: { actions: ["number"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: [],
  // 공개 전까지 hidden. 다 만들면 beta
  status: "hidden",
} as const satisfies GameManifest;

export type TemplateParallelDifficulty = (typeof manifest.difficulties)[number];
