// 파이프 연결 (docs/GAMES.md "파이프 연결", SPEC M5-90, Q125)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "pipe-connect",
  // 규칙(판 생성 값 포함, SPEC Q126)이 바뀌면 올린다
  version: 1,
  kind: "board",
  // 혼자면 순위 대신 이은 시간을 보여 준다 (SPEC Q17)
  players: { min: 1, max: 12 },
  // 보통 5×5, 어려움 6×6 (SPEC Q125)
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  // 보통·어려움 모두 60초 (SPEC Q125)
  durationSec: 60,
  // 모두 이으면 5초 뒤 끝 (제한시간을 넘으면 제한시간, SPEC M5-69). 이었는지는 rules.done
  allDoneEndSec: 5,
  // 이은 시간(ms, 1/100초 단위로 내림)이 빠른 순. 같으면 공동. 못 이은 사람은 eliminated(공동 꼴찌, 0점)
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 타일을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  // 판을 꽉 채워 누르는 게임이라 세로가 짧은 3:4 캔버스(720×960)로 그린다 (ADR-49)
  stageAspect: "3:4",
  platforms: { keyboard: true, touch: true },
  tags: ["puzzle", "race"],
  status: "beta",
} as const satisfies GameManifest;

export type PipeConnectDifficulty = (typeof manifest.difficulties)[number];
