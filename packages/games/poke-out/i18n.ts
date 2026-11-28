// 여의봉 게임 문구. 일본어는 보류 (SPEC Q5)
export const i18n = {
  ko: {
    name: "여의봉 게임",
    /** 혼자 플레이의 허수아비 이름표 (씬) */
    dummy: "허수아비",
    /** 라운드 시작 전 설명의 "무엇을 하는가" (M3-10) */
    goal: "여의봉으로 밀어 떨어뜨리세요. 무대는 바깥쪽 타일부터 사라집니다",
    /** 라운드 시작 전 설명의 "어떻게 하는가" (M3-10) */
    howTo:
      "방향키로 이동, 스페이스로 여의봉. 같은 방향 2연타(터치는 조이스틱을 바깥까지 밀기)로 달리기",
  },
  en: {
    name: "Poke Out",
    dummy: "Dummy",
    goal: "Poke the others off the stage. The stage crumbles from the outer tiles in",
    howTo:
      "Arrow keys to move, Space to poke. Double-tap a direction — or push the joystick to the edge — to run",
  },
} as const;

export type PokeOutText = keyof (typeof i18n)["ko"];
