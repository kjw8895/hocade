// 도형 맞추기 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-10 사용자 결정 (SPEC Q127). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "도형 맞추기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "모든 조각을 판에 넣기\n끌어 놓기, 누르면 돌리기, 판 위에서 누르면 빼기\n먼저 채우면 1등",
    /** 라운드 결과: 시간 안에 못 채움 (resultText noPlayLabel) */
    noPlayLabel: "못 채웠어요",
    /** 씬: 다 채웠을 때 큰 글 */
    done: "완성!",
    /** 씬: 완성 글 아래 (time = "12.34") */
    doneSub: "{time}초",
    /** 씬: 다 채운 뒤 기다리는 동안 */
    waiting: "다른 사람을 기다리는 중",
  },
  en: {
    name: "Shape Fit",
    howTo:
      "Fit every piece into the board\nDrag to place, tap to rotate, tap on the board to remove\nFirst to fill it wins",
    noPlayLabel: "Not filled",
    done: "Done!",
    doneSub: "{time}s",
    waiting: "Waiting for others",
  },
} as const;

export type ShapeFitText = keyof (typeof i18n)["ko"];
