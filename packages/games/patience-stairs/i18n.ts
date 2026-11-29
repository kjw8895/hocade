// 인내의 계단 문구. 영어 이름은 임시 (M6-2에서 정한다), 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "인내의 계단",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "발판을 점프로 올라 꼭대기에 먼저 닿으세요",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo: "방향키로 좌우 이동, 스페이스로 점프. 터치는 조이스틱과 A 버튼",
    /** 혼자 하다 제한시간 안에 못 올랐을 때 결과 (resultText noRecord) */
    noRecordLabel: "시간 안에 못 올랐어요",
  },
  en: {
    name: "Patience Stairs",
    goal: "Jump up the platforms and reach the top first",
    howTo: "Arrow keys to move, Space to jump. On touch, use the joystick and the A button",
    noRecordLabel: "Didn't reach the top in time",
  },
} as const;

export type PatienceStairsText = keyof (typeof i18n)["ko"];
