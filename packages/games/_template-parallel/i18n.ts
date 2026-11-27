// template-parallel 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "template-parallel",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "화면에 나온 숫자를 그대로 입력하세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "숫자 키로 입력, Enter로 제출, Backspace로 지우기. 화면 숫자패드도 됩니다",
  },
} as const;

export type TemplateParallelText = keyof (typeof i18n)["ko"];
