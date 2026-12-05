// 10초세기 (docs/GAMES.md)
import type { GameManifest } from "@hocade/shared";

export const manifest = {
  id: "ten-seconds",
  // 규칙(목표 시각·허용 차이·가림 시각·제한시간·탈락)이 바뀌면 올린다. 3: 보통도 5초부터 가린다 (M5-47),
  // 4: 어려움은 10초 초과·안 멈춤이 탈락 (M10-26), 5: 보통은 가리지 않고 어려움처럼 탈락 (M5-73),
  // 6: 탈락을 없애고 두 난이도 모두 오차로만 순위 (M5-92)
  version: 6,
  kind: "parallel",
  // 혼자서도 할 수 있다 (1인 경기는 순위 대신 자기 기록을 보여 준다, SPEC Q17)
  players: { min: 1, max: 12 },
  // 어려움만 3초부터 숫자가 가려진다. 채점은 두 난이도가 같다 (docs/GAMES.md)
  difficulties: ["normal", "hard"],
  defaultDifficulty: "normal",
  durationSec: 15,
  // 오차(ms)가 작은 순, 같으면 공동 순위 (SPEC Q47). 멈춘 기록은 순위표의 record로 함께 싣는다
  scoring: { metric: "time", order: "asc", tieBreak: "shared" },
  // 스페이스(키보드)·A 버튼(터치)으로 멈춘다. 누른 순간의 시각은 action1At으로 받는다
  input: { actions: ["action1"] },
  stage: "light",
  // 남은 초(15 → 5)가 경과 10.00초를 그대로 알려 준다. 상단은 게이지만 보여 준다
  hideTimerSeconds: true,
  platforms: { keyboard: true, touch: true },
  tags: ["timing"],
  status: "beta",
} as const satisfies GameManifest;

export type TenSecondsDifficulty = (typeof manifest.difficulties)[number];
