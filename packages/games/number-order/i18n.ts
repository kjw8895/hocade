// 순서대로 콕 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "순서대로 콕",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "1부터 차례로 숫자 타일을 누르세요. 누른 타일은 더 큰 숫자로 바뀝니다. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "위에 보이는 다음 숫자가 적힌 타일을 누르기",
  },
} as const;

export type NumberOrderText = keyof (typeof i18n)["ko"];
