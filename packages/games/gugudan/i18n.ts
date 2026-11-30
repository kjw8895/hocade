// 구구단 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "구구단",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "20초 동안 곱셈을 많이 푸세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "숫자 키로 입력, Enter로 제출, Backspace로 지우기",
  },
  en: {
    name: "Times Tables",
    goal: "Solve as many multiplications as you can in 20 seconds. +1 for a correct answer, −1 for a wrong one",
    howTo: "Type with the number keys, Enter to submit, Backspace to delete",
  },
} as const;

export type GugudanText = keyof (typeof i18n)["ko"];
