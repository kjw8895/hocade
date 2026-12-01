// 눈치 숫자 (unique-pick) — A형 판형. 규칙: docs/GAMES.md "눈치 숫자" (SPEC M5-63, Q97)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "unique-pick",
  // 규칙이 바뀌면 올린다
  version: 1,
  kind: "board",
  // 3~12명 + 혼자 연습. 2명은 안 된다 (SPEC Q17, 2026-12-01 사용자 결정)
  players: { min: 3, max: 12, solo: true },
  // 난이도 없음 (방 설정과 상관없이 고정)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // 고르기 10초. 그 뒤 라운드 결과 앞에 공개 10초 (SPEC M5-62)
  durationSec: 10,
  revealSec: 10,
  // 혼자 고른 숫자가 큰 순. 숫자가 서로 달라 동점이 없다 (겹치면 탈락)
  scoring: { metric: "number", order: "desc", tieBreak: "shared" },
  // 숫자 칸을 누르고(pointer), ←→로 옮기고(direction), Space로 가린다(action1).
  // 터치는 씬이 가리기 버튼을 직접 그리므로 자동 A 버튼을 끈다
  input: { actions: ["pointer", "direction", "action1"], touchButtons: false },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tags: ["party"],
  status: "beta",
} as const satisfies GameManifest;

export type UniquePickDifficulty = (typeof manifest.difficulties)[number];
