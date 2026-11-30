// 순서대로 콕 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "순서대로 콕",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "화면 위에 나온 숫자의 타일을 찾아 누르기",
    /** 씬: 다음에 눌러야 할 숫자 안내 */
    next: "다음 숫자",
  },
  en: {
    name: "Tap in Order",
    howTo: "Find and tap the tile with the number shown at the top",
    next: "Next number",
  },
} as const;

export type NumberOrderText = keyof (typeof i18n)["ko"];
