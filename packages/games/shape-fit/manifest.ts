// 도형 맞추기 (docs/GAMES.md "도형 맞추기", SPEC M5-93, Q127)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "shape-fit",
  // 규칙(판 생성 값 포함, SPEC Q128)이 바뀌면 올린다
  version: 3,
  kind: "board",
  // 혼자면 순위 대신 채운 시간을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 칸 종류(사각형·삼각형)는 두 난이도 모두 라운드마다 시드로 고른다. 난이도는 판 크기와 조각으로만 나눈다 (SPEC Q127)
  // 매우 어려움은 오늘의 도전용, 방에서는 고를 수 없다 (SPEC Q130·Q131)
  difficulties: ["normal", "hard", "very-hard"],
  defaultDifficulty: "normal",
  // 모든 난이도 90초, 블록 굴리기와 같다 (SPEC Q127·M5-95)
  durationSec: 90,
  // 모두 채우면 5초 뒤 끝 (제한시간을 넘으면 제한시간, SPEC M5-69). 채웠는지는 rules.done
  allDoneEndSec: 5,
  // 채운 시간(ms, 1/100초 단위로 내림)이 빠른 순. 같으면 공동. 못 채운 사람은 eliminated(공동 꼴찌, 0점)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 조각을 끌어 놓고 눌러 돌린다
  input: { actions: ["pointer"] },
  stage: "light",
  // 판과 보관함을 함께 그리는 게임이라 세로가 짧은 3:4 캔버스(720×960)로 그린다 (ADR-49)
  stageAspect: "3:4",
  platforms: { keyboard: true, touch: true },
  tags: ["puzzle", "race"],
  // 방 경기와 오늘의 도전 순환 (SPEC M10-49. 순환 순서는 games 등록 순서)
  modes: ["room", "daily"],
} as const satisfies GameManifest;

export type ShapeFitDifficulty = (typeof manifest.difficulties)[number];
