// 다른 색 한 칸 문구. 일본어는 보류 (SPEC Q5). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "다른 색 한 칸",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo: "색이 살짝 다른 한 칸을 찾아 누르기. 12판을 가장 빨리 풀면 1등, 틀리면 2초 감점",
    /** 씬: 틀렸을 때 떠오르는 감점 (sec = 감점 초) */
    penalty: "+{sec}초",
    /** 씬: 12판을 다 풀었을 때 */
    done: "다 풀었어요",
    /** 씬: 다 푼 뒤 틀린 횟수 */
    wrongCount: "감점 {n}번",
    /** 혼자 하다 시간 안에 다 못 풀었을 때 결과 (resultText noRecord) */
    noRecordLabel: "시간 안에 다 못 풀었어요",
  },
  en: {
    name: "Odd Tile",
    howTo:
      "Find and tap the one tile with a slightly different shade. Fastest to clear 12 boards wins. Each miss adds 2 seconds",
    penalty: "+{sec}s",
    done: "All clear",
    wrongCount: "Penalties: {n}",
    noRecordLabel: "Didn't clear all boards in time",
  },
} as const;

export type OddTileText = keyof (typeof i18n)["ko"];
