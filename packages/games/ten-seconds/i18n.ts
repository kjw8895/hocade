// 10초세기 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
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
  },
} as const;

export type TenSecondsText = keyof (typeof i18n)["ko"];
