// 미로탈출 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-11-30 사용자 결정 (처음 "미로찾기")
export const i18n = {
  ko: {
    name: "미로탈출",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: 방향키 이동, 스페이스 벽 부수기\n터치: 조이스틱, A 버튼",
    /** 터치 A 버튼 이름. 스크린리더가 읽는다 (SPEC M5-23) */
    "touch.action1": "벽 부수기",
    /** 혼자 하다 제한시간 안에 못 닿았을 때 결과 (resultText noRecord) */
    noRecordLabel: "시간 안에 못 나왔어요",
    /** 남은 벽 부수기 (씬 HUD) */
    breaksLeft: "벽 부수기",
  },
  en: {
    name: "Maze Escape",
    howTo: "Keyboard: arrow keys to move, Space to break a wall\nTouch: joystick, A button",
    "touch.action1": "Break wall",
    noRecordLabel: "Didn't escape in time",
    breaksLeft: "Wall break",
  },
} as const;

export type MazeText = keyof (typeof i18n)["ko"];
