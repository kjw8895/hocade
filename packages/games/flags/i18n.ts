// 만국기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "만국기",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "처음에 하나씩 보여 주는 국기 5개를 외웠다가 카드에서 골라 제출하세요. 맞힌 개수가 많을수록 위",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "카드를 눌러 고르고(다시 누르면 해제) 제출 버튼. 같은 개수면 먼저 제출한 사람이 위",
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
    goal: "Memorize the 5 flags shown one by one, then pick them out of the cards. More correct flags ranks higher",
    howTo:
      "Tap a card to pick it (tap again to unpick), then press Submit. On a tie, whoever submits first ranks higher",
    memorize: "Memorize these flags",
    pick: "Pick the flags you saw",
    submit: "Submit ({picked}/{total})",
    submitted: "Submitted",
  },
} as const;

export type FlagsText = keyof (typeof i18n)["ko"];
