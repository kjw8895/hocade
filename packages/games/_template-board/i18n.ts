// template-board 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-board",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "처음에 보여 준 숫자를 기억했다가 카드에서 골라 제출하세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "카드를 눌러 고르고(다시 누르면 해제) 제출 버튼을 누르세요",
    /** 씬: 제출 버튼 (picked = 고른 수, total = 골라야 하는 수) */
    submit: "제출 ({picked}/{total})",
    /** 씬: 제출 뒤 */
    submitted: "제출함",
  },
  en: {
    name: "template-board",
    goal: "Memorize the numbers shown at the start, then pick them out of the cards",
    howTo: "Tap a card to pick it (tap again to unpick), then press Submit",
    submit: "Submit ({picked}/{total})",
    submitted: "Submitted",
  },
} as const;

export type TemplateBoardText = keyof (typeof i18n)["ko"];
