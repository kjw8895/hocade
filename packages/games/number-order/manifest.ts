// 순서대로 콕 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "number-order",
  // 규칙(타일 수·배점·숫자가 나오는 방식)이 바뀌면 올린다
  version: 2,
  kind: "board",
  // 문제 풀이형 공통: 1~12명. 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 20,
  // 점수형 공통 규칙: 정답 +1·오답 -1, 같은 점수는 공동 순위 (SPEC Q45·Q47)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 타일을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex"],
  status: "beta",
} as const satisfies GameManifest;
