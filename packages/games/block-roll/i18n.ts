// 블록 굴리기 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-01 사용자 결정. 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "블록 굴리기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "블록을 굴려 구멍에 세워서 넣으면 도착. 먼저 들어온 사람이 1등\n무대 밖으로 나가면 떨어지고 처음 자리에서 다시 시작해요\n키보드: 방향키, 터치: 왼쪽 아래 방향키",
    /** 라운드 결과: 시간 안에 못 넣음 (resultText noPlayLabel) */
    noPlayLabel: "못 넣었어요",
    /** 씬: 낙하 횟수 (n) */
    falls: "낙하 {n}",
    /** 씬: 도착했을 때 큰 글 */
    arrived: "도착!",
    /** 씬: 도착 글 아래 (time = "12.34", n = 낙하 횟수) */
    arrivedSub: "{time}초 · 낙하 {n}",
    /** 씬: 도착한 뒤 기다리는 동안 */
    waiting: "다른 사람을 기다리는 중",
  },
  en: {
    name: "Block Roll",
    howTo:
      "Roll the block and stand it up in the hole. First one in wins\nRoll off the edge and you fall back to the start\nKeyboard: arrow keys. Touch: arrow pad at bottom left",
    noPlayLabel: "Didn't make it",
    falls: "Falls {n}",
    arrived: "In!",
    arrivedSub: "{time}s · Falls {n}",
    waiting: "Waiting for others",
  },
} as const;

export type BlockRollText = keyof (typeof i18n)["ko"];
