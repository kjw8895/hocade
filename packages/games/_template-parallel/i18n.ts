// template-parallel 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-parallel",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "숫자 키로 입력, Enter로 제출, Backspace로 지우기. 화면 숫자패드도 됩니다",
  },
  en: {
    name: "template-parallel",
    howTo:
      "Type with the number keys, Enter to submit, Backspace to delete. The on-screen keypad works too",
  },
} as const;

export type TemplateParallelText = keyof (typeof i18n)["ko"];
