// 10초세기 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "10초세기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "키보드: 스페이스\n터치: A 버튼",
    /** 터치 A 버튼 이름. 스크린리더가 읽는다 (SPEC M5-23) */
    "touch.action1": "멈추기",
    /** 라운드 시작 전 설명에 빨간 글씨로 더한다 (M10-26, 선택 키 note.<난이도>). 탈락은 두 난이도 모두라 문구가 같다 (M5-73) */
    "note.normal": "10초를 넘기거나 멈추지 않으면 탈락이에요. 탈락은 공동 꼴찌, 0점이에요",
    "note.hard": "10초를 넘기거나 멈추지 않으면 탈락이에요. 탈락은 공동 꼴찌, 0점이에요",
    /** 결과 화면에서 순위를 정한 값(value)의 이름. 기록(record) 옆에 붙는다 */
    valueLabel: "오차",
    /** 씬: 목표 시각 (seconds = 10.00) */
    target: "{seconds}초에 멈추기",
    /** 씬: 터치 기기 안내 */
    stopTouch: "A 버튼으로 멈추기",
    /** 씬: 키보드 안내 */
    stopKey: "스페이스로 멈추기",
    /** 씬: 기회는 한 번뿐 */
    oneTry: "기회는 한 번",
    /** 씬: 멈춘 뒤 */
    stopped: "멈췄어요! 결과를 기다리는 중",
  },
  en: {
    name: "Ten Seconds",
    howTo: "Keyboard: Space\nTouch: A button",
    "touch.action1": "Stop",
    "note.normal":
      "Go over 10 seconds or never stop and you're out. Everyone who's out ties for last with 0 points",
    "note.hard":
      "Go over 10 seconds or never stop and you're out. Everyone who's out ties for last with 0 points",
    valueLabel: "off by",
    target: "Stop at {seconds}s",
    stopTouch: "Press A to stop",
    stopKey: "Press Space to stop",
    oneTry: "One try only",
    stopped: "Stopped! Waiting for the results",
  },
} as const;

export type TenSecondsText = keyof (typeof i18n)["ko"];
