// template-realtime 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-realtime",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: 방향키·WASD 이동\n터치: 왼쪽 아래 조이스틱",
  },
  en: {
    name: "template-realtime",
    howTo: "Keyboard: arrow keys or WASD to move\nTouch: joystick at the bottom left",
  },
} as const;

export type TemplateRealtimeText = keyof (typeof i18n)["ko"];
