// 블록 굴리기 (docs/GAMES.md "블록 굴리기", SPEC M5-66·M5-68, Q104)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "block-roll",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 4,
  kind: "board",
  // 혼자면 순위 대신 도착 시간을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통 9×5, 어려움 12×7 (SPEC Q104·M5-72), 매우 어려움 15×9 (Q131, 방에서는 고를 수 없다 Q130)
  difficulties: ["normal", "hard", "very-hard"],
  defaultDifficulty: "normal",
  durationSec: 90,
  // 모두 도착하면 5초 뒤 끝 (제한시간을 넘으면 제한시간, SPEC M5-69). 도착은 rules.done
  allDoneEndSec: 5,
  // 도착 시간(ms, 1/100초 단위로 내림)이 빠른 순. 같으면 result.atMs(= 낙하 횟수)가 적은 쪽이 위.
  // 못 넣은 사람은 eliminated(공동 꼴찌, 0점)
  scoring: { metric: "time", order: "asc", tieBreak: "earliest" },
  // 방향키는 누를 때 한 번(dirs 에지). 터치 방향키는 씬이 화면 아래 가운데에 그린다 (ARCHITECTURE §11.3)
  input: { actions: ["direction"] },
  // 짙은 초록 펠트 무대 (나무 보드, 시안 결정)
  stage: "dark",
  platforms: { keyboard: true, touch: true },
  tags: ["puzzle", "race"],
  // 방 경기와 오늘의 도전 순환 (SPEC M10-49. 순환 순서는 games 등록 순서)
  modes: ["room", "daily"],
} as const satisfies GameManifest;

export type BlockRollDifficulty = (typeof manifest.difficulties)[number];
