// 한붓그리기 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-11 사용자 결정 (SPEC Q133). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "한붓그리기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "시작 칸에서 모든 빈칸을 한 번씩 지나며 한 줄로 잇기\n터치: 끌어서 긋기, 지나온 칸을 누르면 되돌리기\n키보드: 방향키로 한 칸씩\n먼저 완성하면 1등",
    /** 라운드 결과: 시간 안에 못 그음 (resultText noPlayLabel) */
    noPlayLabel: "못 그었어요",
    /** 씬: 판 아래 진행 (done = 지난 칸, total = 전체 칸) */
    progress: "{done} / {total}칸",
    /** 씬: 완성했을 때 큰 글 */
    done: "완성!",
    /** 씬: 완성 글 아래 (time = "12.34") */
    doneSub: "{time}초",
    /** 씬: 완성한 뒤 기다리는 동안 */
    waiting: "다른 사람을 기다리는 중",
  },
  en: {
    name: "One Stroke",
    howTo:
      "Draw one line from the start that visits every open cell once\nTouch: drag to draw, tap a visited cell to undo\nKeyboard: arrow keys move one cell\nFirst to finish wins",
    noPlayLabel: "Not finished",
    progress: "{done} / {total}",
    done: "Done!",
    doneSub: "{time}s",
    waiting: "Waiting for others",
  },
} as const;

export type OneStrokeText = keyof (typeof i18n)["ko"];
