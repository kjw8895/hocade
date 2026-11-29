// template-lane 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "template-lane",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "누구보다 먼저 결승선까지 올라가세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키·WASD로 이동. 터치는 왼쪽 아래 조이스틱",
  },
  en: {
    name: "template-lane",
    goal: "Climb to the finish line before anyone else",
    howTo: "Arrow keys or WASD to move. On touch, use the joystick at the bottom left",
  },
} as const;

export type TemplateLaneText = keyof (typeof i18n)["ko"];
