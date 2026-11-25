// 여의봉 게임 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "여의봉 게임",
    dummy: "허수아비",
    howTo: "방향키로 이동, 스페이스로 여의봉! 상대를 무대 밖으로 밀어내세요",
  },
} as const;

export type PokeOutText = keyof (typeof i18n)["ko"];
