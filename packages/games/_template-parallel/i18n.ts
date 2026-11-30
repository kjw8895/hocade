// template-parallel 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-parallel",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: 숫자 입력, Enter 제출, Backspace 지우기\n터치: 화면 숫자패드",
  },
  en: {
    name: "template-parallel",
    howTo: "Keyboard: type numbers, Enter to submit, Backspace to delete\nTouch: on-screen keypad",
  },
} as const;

export type TemplateParallelText = keyof (typeof i18n)["ko"];
