// 다른 색 한 칸 문구. 일본어는 보류 (SPEC Q5). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "다른 색 한 칸",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "색이 살짝 다른 한 칸을 찾아 누르기\n한 판 풀 때마다 +1점, 틀리면 -1점\n같은 점수면 먼저 도달한 사람이 높은 순위",
    /** 씬: 틀렸을 때 떠오르는 감점 (n = 감점 점수) */
    penalty: "-{n}점",
    /** 씬: 14판을 다 풀었을 때 */
    done: "다 풀었어요",
    /** 씬: 다 푼 뒤 틀린 횟수 */
    wrongCount: "감점 {n}번",
  },
  en: {
    name: "Odd Tile",
    howTo:
      "Find and tap the one tile with a slightly different shade\n+1 for each board, -1 for a miss\nOn equal scores, whoever got there first wins",
    penalty: "-{n} pt",
    done: "All clear",
    wrongCount: "Penalties: {n}",
  },
} as const;

export type OddTileText = keyof (typeof i18n)["ko"];
