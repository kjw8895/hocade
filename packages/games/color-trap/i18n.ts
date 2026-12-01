// 글자 말고 색깔 문구. 일본어는 보류 (SPEC Q5). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "글자 말고 색깔",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "글자 뜻 말고 칠해진 색의 버튼 누르기\n키보드: 보통 ← →, 어려움 ← ↓ →\n터치: 화면 버튼",
    /** 씬: 색 이름 글자 (색 번호 0·1·2) */
    red: "빨강",
    blue: "파랑",
    yellow: "노랑",
  },
  en: {
    name: "Color Trap",
    howTo:
      "Ignore what the word says and press the button for its ink colour\nKeyboard: Normal ← →, Hard ← ↓ →\nTouch: on-screen buttons",
    red: "RED",
    blue: "BLUE",
    yellow: "YELLOW",
  },
} as const;

export type ColorTrapText = keyof (typeof i18n)["ko"];
