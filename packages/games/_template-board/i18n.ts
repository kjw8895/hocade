// template-board 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-board",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "카드를 눌러 고르고(다시 누르면 해제) 제출 버튼을 누르세요",
    /** 씬: 제출 버튼 (picked = 고른 수, total = 골라야 하는 수) */
    submit: "제출 ({picked}/{total})",
    /** 씬: 제출 뒤 */
    submitted: "제출함",
  },
  en: {
    name: "template-board",
    howTo: "Tap a card to pick it (tap again to unpick), then press Submit",
    submit: "Submit ({picked}/{total})",
    submitted: "Submitted",
  },
} as const;

export type TemplateBoardText = keyof (typeof i18n)["ko"];
