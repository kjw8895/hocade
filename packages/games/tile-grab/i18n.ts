// 땅따먹기 문구. 일본어는 보류 (SPEC Q5). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "땅따먹기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "타일을 눌러 내 색으로 칠하기\n상대 타일도 누르면 바로 내 색\n끝났을 때 내 색이 가장 많으면 1등\n타일 수가 같으면 공동 순위",
    /** 씬: 위쪽 내 색 동그라미 옆 */
    myColor: "내 색",
    /** 결과: 라운드 순위의 값 글 ("점" 대신, apps/web/lib/resultText.ts) */
    pointsLabel: "{value}칸",
  },
  en: {
    name: "Tile Grab",
    howTo:
      "Tap tiles to paint them your color\nTap a rival's tile to take it instantly\nMost tiles when time runs out wins\nEqual tile counts share the rank",
    myColor: "Your color",
    pointsLabel: "{value} tiles",
  },
} as const;

export type TileGrabText = keyof (typeof i18n)["ko"];
