// 그린라이트 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-12 사용자 결정 (SPEC Q136). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "그린라이트",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "아래 칸 초록이 켜지면 바로 누르기\n노랑·깜빡임·번쩍임은 가짜, 누르면 실격\n키보드: 스페이스\n터치: 화면 아무 곳이나\n다섯 번 평균이 가장 빠르면 1등",
    /** 라운드 시작 전 빨간 안내 (lobby gameIntro note, 난이도가 normal 하나라 늘 보인다) */
    "note.normal": "초록 전에 누르면 실격",
    /** 씬: 기다리는 동안 안내 */
    hint: "초록이면 누르기",
    /** 씬: 한 문제 기록 (value = "0.287") */
    seconds: "{value}초",
    /** 씬: 실격·늦음 큰 글씨와 이유 */
    "title.early": "실격!",
    "title.fast": "실격!",
    "title.late": "늦었어요",
    "reason.early": "초록 전에 눌렀어요",
    "reason.fast": "너무 빨라요 (0.1초 미만)",
    "reason.late": "1초 안에 눌러야 해요",
    /** 씬: 다섯 문제를 다 한 뒤 (value = "0.312") */
    average: "평균 {value}초",
    waiting: "다른 사람을 기다리는 중",
    done: "다섯 번 끝",
  },
  en: {
    name: "Green Light",
    howTo:
      "Press as soon as the bottom light turns green\nYellow, blinks and flashes are fakes. Pressing on them is a foul\nKeyboard: Space\nTouch: tap anywhere\nFastest average of five wins",
    "note.normal": "Pressing before green is a foul",
    hint: "Press on green",
    seconds: "{value}s",
    "title.early": "Foul!",
    "title.fast": "Foul!",
    "title.late": "Too late",
    "reason.early": "You pressed before green",
    "reason.fast": "Too fast (under 0.1s)",
    "reason.late": "Press within 1 second",
    average: "Average {value}s",
    waiting: "Waiting for others",
    done: "All five done",
  },
} as const;

export type GreenLightText = keyof (typeof i18n)["ko"];
