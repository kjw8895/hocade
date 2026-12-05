// 땅따먹기 (docs/GAMES.md, SPEC M5-86)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "tile-grab",
  // 규칙(판 크기·칸 주인 규칙·채점)이 바뀌면 올린다
  version: 1,
  kind: "board",
  // 로비는 2~12명. 혼자면 판을 다 칠해 늘 1등이라 혼자 하는 경기에는 두지 않는다.
  // 경기 중 1명이 되어도 그대로 진행한다 (SPEC Q19·Q121)
  players: { min: 2, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 20초는 2026-12-05 사용자 결정 (SPEC Q119)
  durationSec: 20,
  // 끝났을 때 내 칸이 많은 순, 같으면 공동 순위 (SPEC Q121)
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  // 칸을 누른다
  input: { actions: ["pointer"] },
  stage: "light",
  // 판을 꽉 채워 누르는 게임이라 세로가 짧은 3:4 캔버스(720×960)로 그린다. 폰에서 판이 화면 너비를 거의 다 쓴다 (ADR-49)
  stageAspect: "3:4",
  platforms: { keyboard: true, touch: true },
  tags: ["reflex", "party"],
  // 마감 직전에 누른 수가 핑 때문에 버려지지 않게 0.3초 더 받는다 (SPEC Q122, ARCHITECTURE §7.2)
  lateMs: 300,
  status: "beta",
} as const satisfies GameManifest;

export type TileGrabDifficulty = (typeof manifest.difficulties)[number];
