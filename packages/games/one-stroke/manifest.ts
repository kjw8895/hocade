// 한붓그리기 (docs/GAMES.md "한붓그리기", SPEC M5-96, Q133)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "one-stroke",
  // 규칙(판 생성 값 포함, SPEC Q134)이 바뀌면 올린다. 2: 매우 어려움 8×8·끝 칸 고정 (M5-99)
  version: 2,
  kind: "board",
  // 혼자면 순위 대신 완성 시간을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통 5×5, 어려움 6×6 (SPEC Q133). 매우 어려움 8×8·끝 칸 고정은 오늘의 도전용, 방에서는 고를 수 없다 (SPEC Q130)
  difficulties: ["normal", "hard", "very-hard"],
  defaultDifficulty: "normal",
  // 보통·어려움 모두 60초 (SPEC Q133)
  durationSec: 60,
  // 모두 완성하면 5초 뒤 끝 (제한시간을 넘으면 제한시간, SPEC M5-69). 완성했는지는 rules.done
  allDoneEndSec: 5,
  // 완성 시간(ms, 1/100초 단위로 내림)이 빠른 순. 같으면 공동. 못 한 사람은 eliminated(공동 꼴찌, 0점)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 칸을 끌거나 누른다. PC는 방향키·WASD로 한 칸씩 (direction은 터치 UI를 자동으로 그리지 않는다)
  input: { actions: ["pointer", "direction"] },
  stage: "light",
  // 판을 꽉 채워 긋는 게임이라 세로가 짧은 3:4 캔버스(720×960)로 그린다 (ADR-49)
  stageAspect: "3:4",
  platforms: { keyboard: true, touch: true },
  tags: ["puzzle", "race"],
  // 방 경기와 오늘의 도전 순환 (SPEC M10-49. 순환 순서는 games 등록 순서)
  modes: ["room", "daily"],
} as const satisfies GameManifest;

export type OneStrokeDifficulty = (typeof manifest.difficulties)[number];
