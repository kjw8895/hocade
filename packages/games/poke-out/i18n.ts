// 여의봉 게임 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "여의봉 게임",
    dummy: "허수아비",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "여의봉으로 밀어 떨어뜨리세요. 무대는 바깥쪽 타일부터 사라집니다",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키로 이동, 스페이스로 여의봉, 같은 방향 2연타로 달리기",
  },
} as const;

export type PokeOutText = keyof (typeof i18n)["ko"];
