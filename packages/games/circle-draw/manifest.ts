// 원 그리기 (docs/GAMES.md "원 그리기", SPEC M5-100, Q135)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "circle-draw",
  // 규칙(점수 계산·감싸기 판정)이 바뀌면 올린다
  version: 1,
  kind: "board",
  // 혼자면 순위 대신 자기 점수를 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 같다 (SPEC Q135)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 한 번만 그린다. 15초 (SPEC Q135)
  durationSec: 15,
  // 모두 그리면 3초 뒤 끝 (그렸는지는 rules.done, SPEC M5-69)
  allDoneEndSec: 3,
  // 라운드 결과 앞 공개 6초: 캐릭터가 자기 원이 그려진 판을 들고 낮은 점수부터 (SPEC M5-62, Q135)
  revealSec: 6,
  // 동그란 정도 0.1% 단위 정수(873 = 87.3%)가 높은 순. 같으면 공동. 안 그린 사람은 eliminated(공동 꼴찌, 0점)
  scoring: { metric: "points", order: "desc", tieBreak: "shared", decimals: 1 },
  // 판 위를 끌어 그린다 (터치 UI 자동 배치 없음)
  input: { actions: ["pointer"] },
  stage: "light",
  // 판을 크게 쓰는 게임이라 세로가 짧은 3:4 캔버스(720×960)로 그린다 (ADR-49)
  stageAspect: "3:4",
  platforms: { keyboard: true, touch: true },
  tags: ["party"],
  // 마감 직전에 손을 뗀 선이 핑 때문에 버려지지 않게 0.3초 더 받는다 (SPEC Q122)
  lateMs: 300,
} as const satisfies GameManifest;

export type CircleDrawDifficulty = (typeof manifest.difficulties)[number];
