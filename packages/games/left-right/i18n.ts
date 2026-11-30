// 편 가르기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "편 가르기",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "맨 앞 캐릭터를 같은 편 쪽으로 보내세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키 ←·→로 편을 고르기 (어려움은 양쪽에 편이 둘씩). 화면 버튼도 됩니다",
  },
  en: {
    name: "Pick a Side",
    goal: "Send the character at the front to their own side. +1 for a correct answer, −1 for a wrong one",
    howTo:
      "Press ← or → to pick a side (on Hard each side has two teams). The on-screen buttons work too",
  },
} as const;

export type LeftRightText = keyof (typeof i18n)["ko"];
