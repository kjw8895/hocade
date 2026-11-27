// 큐브세기 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "큐브세기",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "돌아가는 큐브 더미를 보고 큐브가 모두 몇 개인지 맞히세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "숫자 키로 입력, Enter로 제출, Backspace로 지우기. 화면 숫자패드도 됩니다",
  },
} as const;

export type CubeCountText = keyof (typeof i18n)["ko"];
