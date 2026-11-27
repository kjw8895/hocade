// template-board 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "template-board",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "처음에 보여 준 숫자를 기억했다가 카드에서 골라 제출하세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "카드를 눌러 고르고(다시 누르면 해제) 제출 버튼을 누르세요",
  },
} as const;

export type TemplateBoardText = keyof (typeof i18n)["ko"];
