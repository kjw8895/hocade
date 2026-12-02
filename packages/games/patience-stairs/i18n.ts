// 인내의 계단 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "인내의 계단",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: ← → 이동, 스페이스 점프\n터치: 조이스틱, A 버튼",
    /** 터치 A 버튼 이름. 스크린리더가 읽는다 (SPEC M5-23) */
    "touch.action1": "점프",
    /** 혼자 하다 제한시간 안에 못 올랐을 때 결과 (resultText noRecord) */
    noRecordLabel: "시간 안에 못 올랐어요",
  },
  en: {
    name: "Patience Stairs",
    howTo: "Keyboard: ← → to move, Space to jump\nTouch: joystick, A button",
    "touch.action1": "Jump",
    noRecordLabel: "Didn't reach the top in time",
  },
} as const;

export type PatienceStairsText = keyof (typeof i18n)["ko"];
