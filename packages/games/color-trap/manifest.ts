// 글자 말고 색깔 (docs/GAMES.md, SPEC M5-60)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "color-trap",
  // 규칙(색 수·일치 비율·배점)이 바뀌면 올린다
  version: 1,
  kind: "parallel",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통 2색(빨강·파랑), 어려움 3색(+노랑). 색 수 = 버튼 수 (docs/GAMES.md)
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  // 임시값 (SPEC Q96)
  durationSec: 20,
  // 점수형 공통 규칙: 정답 +1·오답 -1, 같은 점수는 공동 순위 (SPEC Q45·Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 방향키를 "누르는 순간 한 번"으로 받는다. 터치 색 버튼은 씬이 그린다 (편 가르기와 같다)
  input: { actions: ["direction"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex"],
  status: "beta",
} as const satisfies GameManifest;

export type ColorTrapDifficulty = (typeof manifest.difficulties)[number];
