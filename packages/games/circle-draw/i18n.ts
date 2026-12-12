// 원 그리기 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-12 사용자 결정 (SPEC Q135). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "원 그리기",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "가운데 X를 감싸게 원 한 번 그리기, 손을 떼면 끝\n시작한 곳으로 돌아와 닫기\n터치: 끌어서 그리기\n마우스: 누른 채 끌기\n가장 동그란 원이 1등",
    /** 라운드 시작 전 빨간 안내 (lobby gameIntro note, 난이도가 normal 하나라 늘 보인다) */
    "note.normal": "X보다 작게 그리면 0%",
    /** 라운드 결과 점수 단위 (resultText pointsLabel, value는 소수 한 자리) */
    pointsLabel: "{value}%",
    /** 라운드 결과: 안 그림 (resultText noPlayLabel) */
    noPlayLabel: "안 그렸어요",
    /** 씬: 판 위 안내 (두 줄) */
    guide1: "X를 감싸게 크게",
    guide2: "원 한 번 그리기",
    /** 씬: 0%가 된 이유 */
    missEnclose: "X를 다 감싸야 해요",
    missTurn: "한 바퀴를 다 돌아야 해요",
    /** 씬: 그린 뒤 기다리는 동안 */
    waiting: "다른 사람을 기다리는 중",
    /** 씬: 공개 제목 */
    revealTitle: "원 공개",
    /** 씬: 공개에서 안 그린 사람의 판 */
    notDrawn: "안 그림",
    /** 씬: 공개 끝 제목 (name = 1등 닉네임) */
    winner: "{name} 1등",
    /** 씬: 1등이 여럿일 때 */
    winnerTie: "공동 1등",
    /** 씬: 공개 끝 제목 아래 (score = "96.2") */
    winnerSub: "가장 동그란 원 {score}%",
    /** 씬: 모두 0%거나 안 그렸을 때 */
    noWinner: "1등 없음",
  },
  en: {
    name: "Circle Draw",
    howTo:
      "Draw one circle around the X, lifting ends it\nClose it where you started\nTouch: drag to draw\nMouse: hold and drag\nRoundest circle wins",
    "note.normal": "Drawing smaller than the X scores 0%",
    pointsLabel: "{value}%",
    noPlayLabel: "No circle",
    guide1: "Draw one big circle",
    guide2: "around the X",
    missEnclose: "Go all the way around the X",
    missTurn: "Make a full loop",
    waiting: "Waiting for others",
    revealTitle: "Circles",
    notDrawn: "None",
    winner: "{name} wins",
    winnerTie: "Tie for 1st",
    winnerSub: "Roundest circle {score}%",
    noWinner: "No winner",
  },
} as const;

export type CircleDrawText = keyof (typeof i18n)["ko"];
