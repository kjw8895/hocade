// 여의봉 게임 (docs/GAMES.md, SPEC Q21)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "poke-out",
  // 규칙(수치 포함)이 바뀌면 올린다. 2: 이동 6·여의봉 3.0 / 3: 맞는 범위 = 몸 전체+그림자, 이동 6.6·여의봉 3.9·넉백 2.25 / 4: 조준 보정 ±20°·여의봉 판정 반폭 0.2 / 5: 조준 보정 ±20°·반폭 0.1 / 6: 달리기(2연타)·달리기 찌르기(미끄러짐·넉백 1.5배) / 7: 타일 무대(바깥부터 빨간 표시 후 사라짐) / 8: 이동 6.6→4.0·달리기 ×1.6→×1.5 (M4-9 플레이 테스트) / 9: 늦게 도착한 입력 되감기(ADR-22) / 10: 입력을 틱마다 받아 순서대로 쓰기(ADR-23) / 11: 찌르기 판정을 찌른 사람 화면 기준으로 되감기(ADR-28)
  version: 11,
  kind: "realtime",
  // 혼자면 허수아비 3개와 연습 (GAMES.md)
  players: { min: 1, max: 12 },
  // 난이도 없음: 방 설정과 상관없이 고정 (SPEC Q3·Q24)
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 60,
  scoring: { metric: "survival", order: "desc", tieBreak: "shared" },
  // run: 이동 2연타로 달리기 (버튼 없음, lib/input/run.ts)
  input: { actions: ["move", "action1", "run"] },
  stage: "dark",
  platforms: { keyboard: true, touch: true },
  tickRate: 20,
  tags: ["versus", "action"],
  // 비활성화 (M5-28): 로비 선택지·무작위 후보·소개 페이지에서 빠진다. 다시 켜려면 "beta"로 되돌린다
  status: "hidden",
} as const satisfies GameManifest;
