// 그린라이트 (docs/GAMES.md "그린라이트", SPEC M5-101, Q136)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "green-light",
  // 규칙(신호열 만들기·실격·기록 계산)이 바뀌면 올린다
  version: 1,
  // 모두 같은 신호열(판)을 받아 각자 다섯 문제를 한다. 반응 시간 검증에 받은 시각과 신호열이 함께 필요하다 (Q136)
  kind: "board",
  // 혼자면 순위 대신 자기 평균을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 같다 (SPEC Q136)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 시작 1초 + 5문제 × (대기 최대 6초 + 안 누름 1초 + 쉬기 1초) = 41초에 여유 (SPEC Q136)
  durationSec: 45,
  // 모두 다섯 문제를 끝내면 2초 뒤 끝 (끝났는지는 rules.done, SPEC M5-69)
  allDoneEndSec: 2,
  // 다섯 문제 평균(ms)이 빠른 순, 같으면 공동. 화면은 1ms까지 "0.287초" (SPEC Q136)
  scoring: { metric: "time", order: "asc", tieBreak: "shared", decimals: 3 },
  // 키보드 스페이스(J), 터치·마우스는 화면 아무 곳이나 누른다 (조작 버튼을 그리지 않는다)
  input: { actions: ["pointer", "action1"], touchButtons: false },
  // 밤 거리라 신호등 불빛이 잘 보인다
  stage: "dark",
  platforms: { keyboard: true, touch: true },
  tags: ["timing"],
  // 마감 직전에 누른 수가 핑 때문에 버려지지 않게 0.3초 더 받는다 (SPEC Q122)
  lateMs: 300,
} as const satisfies GameManifest;

export type GreenLightDifficulty = (typeof manifest.difficulties)[number];
