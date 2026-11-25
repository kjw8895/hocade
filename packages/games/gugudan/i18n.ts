// 구구단 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "구구단",
    howTo: "20초 동안 곱셈을 많이 푸세요! 숫자를 누르고 Enter로 제출 (오답은 -1점)",
  },
} as const;

export type GugudanText = keyof (typeof i18n)["ko"];
