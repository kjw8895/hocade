// 가위바위보 문구. 영어·일본어는 M6-2(게임 i18n 연결)에서 채운다 (docs/GAMES.md)
export const i18n = {
  ko: {
    name: "가위바위보",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "맨 앞 손을 이기는 손을 내세요. 정답 +1점, 오답 -1점",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "← 가위, ↓ 바위, → 보. 화면 버튼도 됩니다",
  },
} as const;

export type RockPaperScissorsText = keyof (typeof i18n)["ko"];
