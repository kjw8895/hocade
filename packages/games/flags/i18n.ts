// 만국기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "만국기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "카드를 눌러 고르고 제출 버튼 누르기 (다시 누르면 선택 취소)",
    /** 씬: 외우기 차례 */
    memorize: "국기를 외우세요",
    /** 씬: 고르기 차례 */
    pick: "본 국기를 고르세요",
    /** 씬: 제출 버튼 (picked = 고른 수, total = 골라야 하는 수) */
    submit: "제출 ({picked}/{total})",
    /** 씬: 제출 뒤 */
    submitted: "제출함",
  },
  en: {
    name: "World Flags",
    howTo: "Tap cards to pick them, then press Submit (tap again to unpick)",
    memorize: "Memorize these flags",
    pick: "Pick the flags you saw",
    submit: "Submit ({picked}/{total})",
    submitted: "Submitted",
  },
} as const;

export type FlagsText = keyof (typeof i18n)["ko"];
