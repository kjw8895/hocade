// 눈대중 (docs/GAMES.md "눈대중", SPEC M5-112, Q149)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "eyeball",
  // 규칙(문제 범위·시간표·점수 계산)이 바뀌면 올린다
  version: 2,
  kind: "board",
  // 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 같다 (SPEC Q149)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 네 단계 시간표의 끝 (rules.SCHEDULE). 마지막 단계도 제한시간 2초 전에 닫혀 lateMs가 필요 없다
  durationSec: 42,
  // 모두 마지막 단계를 내면 정답을 2초 보여 주고 끝 (rules.done, SPEC M5-69)
  allDoneEndSec: 2,
  // 네 단계 평균 정확도 0.1% 단위 정수(873 = 87.3%)가 높은 순. 같으면 공동
  scoring: { metric: "points", order: "desc", tieBreak: "shared", decimals: 1 },
  // 점 개수는 숫자 키·숫자패드, 나머지는 판을 끌고 제출 버튼(Enter)
  input: { actions: ["pointer", "number"] },
  stage: "light",
  // 단계마다 남은 시간 막대를 씬이 그린다. 라운드 전체 시간은 헷갈려서 감춘다
  hideTimer: true,
  platforms: { keyboard: true, touch: true },
  tags: ["party"],
} as const satisfies GameManifest;

export type EyeballDifficulty = (typeof manifest.difficulties)[number];
