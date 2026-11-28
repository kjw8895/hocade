// 순서대로 콕 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "순서대로 콕",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "1부터 차례로 숫자 타일을 누르세요. 누른 타일은 더 큰 숫자로 바뀝니다. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "위에 보이는 다음 숫자가 적힌 타일을 누르기",
    /** 씬: 다음에 눌러야 할 숫자 안내 */
    next: "다음 숫자",
  },
  en: {
    name: "Tap in Order",
    goal: "Tap the number tiles in order from 1. A tapped tile turns into a bigger number. +1 for a correct tap, −1 for a wrong one",
    howTo: "Tap the tile showing the next number at the top",
    next: "Next number",
  },
} as const;

export type NumberOrderText = keyof (typeof i18n)["ko"];
