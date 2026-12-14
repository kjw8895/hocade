// 폭탄 돌리기 문구 (시제품 SPEC M5-104, 게임 작업 M5-102가 다듬는다). 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "폭탄 돌리기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "폭탄 든 채 다른 사람에게 닿으면 넘기기. 터질 때 들고 있으면 꼴찌\n키보드: 방향키·WASD 이동\n터치: 왼쪽 아래 조이스틱",
  },
  en: {
    name: "Bomb Pass",
    howTo:
      "Touch someone to pass the bomb. Holding it when it blows puts you last\nKeyboard: arrow keys or WASD to move\nTouch: joystick at the bottom left",
  },
} as const;

export type BombPassText = keyof (typeof i18n)["ko"];
