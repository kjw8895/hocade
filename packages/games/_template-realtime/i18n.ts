// template-realtime 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "template-realtime",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "무대 밖으로 나가지 않고 오래 버티세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키·WASD로 이동. 터치는 왼쪽 아래 조이스틱",
  },
} as const;

export type TemplateRealtimeText = keyof (typeof i18n)["ko"];
