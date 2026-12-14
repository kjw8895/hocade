// 달리기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "달리기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "버튼 연타로 달리기. 먼저 도착하면 1등\n키보드: 스페이스 연타\n터치: A 버튼 연타",
    /** 터치 A 버튼 이름. 스크린리더가 읽는다 (SPEC M5-23) */
    "touch.action1": "달리기",
    /** 혼자 하다 제한시간 안에 못 들어왔을 때 결과 (resultText noRecord) */
    noRecordLabel: "시간 안에 못 들어왔어요",
    /** 도착선 위 간판 */
    finish: "도착",
  },
  en: {
    name: "Sprint",
    howTo:
      "Mash the button to run. First to the finish wins\nKeyboard: mash Space\nTouch: mash the A button",
    "touch.action1": "Run",
    noRecordLabel: "Didn't finish in time",
    finish: "FINISH",
  },
} as const;

export type SprintText = keyof (typeof i18n)["ko"];
