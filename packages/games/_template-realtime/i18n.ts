// template-realtime 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-realtime",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "무대 밖으로 나가지 않고 오래 버티세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키·WASD로 이동. 터치는 왼쪽 아래 조이스틱",
  },
  en: {
    name: "template-realtime",
    goal: "Stay on the stage as long as you can",
    howTo: "Arrow keys or WASD to move. On touch, use the joystick at the bottom left",
  },
} as const;

export type TemplateRealtimeText = keyof (typeof i18n)["ko"];
