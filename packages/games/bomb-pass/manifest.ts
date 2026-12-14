// 폭탄 돌리기 시제품 (SPEC M5-104, ADR-53). 각자 진행형 + 닿음 판정(touch)으로 넘김 넷코드를 확인한다.
// 방에 낸다 (modes: ["room"], staging에서 확인한 뒤 prod에 올린다). 게임 작업(M5-102)이 이어받아
// Q137 값·허수아비·연출을 정한다
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "bomb-pass",
  // 규칙(수치 포함)이 바뀌면 올린다
  version: 1,
  kind: "lane",
  // 로비는 2~12명. 허수아비가 없어 혼자면 들고 있다가 터지고 끝나므로 혼자 하는 경기에는 두지 않는다
  // (2026-12-12 사용자 결정, 허수아비를 넣으면 M5-102에서 1로). 경기 중 1명이 되어도 그대로 진행한다 (SPEC Q19)
  players: { min: 2, max: 12 },
  // 난이도가 하나면 방 설정을 무시한다 (SPEC Q3)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  // Q137 기본안
  durationSec: 60,
  // 오래 버틴 순(ms), 끝까지 남은 사람은 공동 1등
  scoring: { metric: "survival", order: "desc", tieBreak: "shared" },
  // 상단 남은 시간 막대는 그리지 않는다: 폭탄 위 남은 초·반짝임이 있고 라운드는 대개 폭발로 끝난다 (SPEC M5-106, Q140)
  hideTimer: true,
  // 터지면(모두 끝나면) 3초 동안 누가 터졌는지 보여 준 뒤 결과로 넘어간다. 그동안 서버 틱은 멈춰 있다 (SPEC M5-106, Q140)
  allDoneEndSec: 3,
  input: { actions: ["move"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  // 게임 걸음 60Hz, 스냅샷·입력 메시지 20Hz (메시지 하나에 걸음 3개) — SPEC M5-52
  tickRate: 60,
  snapshotRate: 20,
  tags: [],
  // 방 경기에만 나온다 (2026-12-12 사용자 결정, SPEC M5-104)
  modes: ["room"],
} as const satisfies GameManifest;
