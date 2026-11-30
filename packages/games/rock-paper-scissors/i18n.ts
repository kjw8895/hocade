// 가위바위보 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "가위바위보",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "맨 앞 손을 이기는 손을 내세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "← 가위, ↓ 바위, → 보. 화면 버튼도 됩니다",
  },
  en: {
    name: "Rock Paper Scissors",
    goal: "Throw the hand that beats the one at the front. +1 for a correct answer, −1 for a wrong one",
    howTo: "← Scissors, ↓ Rock, → Paper. The on-screen buttons work too",
  },
} as const;

export type RockPaperScissorsText = keyof (typeof i18n)["ko"];
