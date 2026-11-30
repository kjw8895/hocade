// 편 가르기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "편 가르기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: ← → / 터치: 화면 버튼",
  },
  en: {
    name: "Pick a Side",
    howTo: "Keyboard: ← → / Touch: on-screen buttons",
  },
} as const;

export type LeftRightText = keyof (typeof i18n)["ko"];
