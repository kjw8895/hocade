// 10초세기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "10초세기",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "스톱워치를 정확히 10.00초에 멈추세요. 10초에 가까울수록 위",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo:
      "스페이스나 화면 A 버튼으로 멈추기. 기회는 한 번 (숫자는 보통 5초, 어려움 3초부터 가려집니다)",
    /** 결과 화면에서 순위를 정한 값(value)의 이름. 기록(record) 옆에 붙는다 */
    valueLabel: "오차",
    /** 씬: 목표 시각 (seconds = 10.00) */
    target: "{seconds}초에 멈추기",
    /** 씬: 터치 기기 안내 */
    stopTouch: "A 버튼으로 멈추기",
    /** 씬: 키보드 안내 */
    stopKey: "스페이스로 멈추기",
    /** 씬: 기회는 한 번뿐 */
    oneTry: "기회는 한 번",
    /** 씬: 멈춘 뒤 */
    stopped: "멈췄어요! 결과를 기다리는 중",
  },
  en: {
    name: "Ten Seconds",
    goal: "Stop the stopwatch at exactly 10.00 seconds. The closer you get, the higher you rank",
    howTo:
      "Press Space or the on-screen A button to stop. One try only (the digits hide after 5 seconds, or 3 on Hard)",
    valueLabel: "off by",
    target: "Stop at {seconds}s",
    stopTouch: "Press A to stop",
    stopKey: "Press Space to stop",
    oneTry: "One try only",
    stopped: "Stopped! Waiting for the results",
  },
} as const;

export type TenSecondsText = keyof (typeof i18n)["ko"];
