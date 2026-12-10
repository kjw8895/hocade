// 눈치 숫자 문구. 일본어는 보류 (SPEC Q5). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "눈치 숫자",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "다른 사람과 겹치지 않는 가장 큰 숫자를 고르면 1등. 시간 안에는 바꾸기 가능\n숫자를 눌러 고르기, 가리기 버튼으로 숨기기\n키보드: ← → 고르기, Space 가리기",
    /** 씬: 고르기 안내 (두 줄) */
    guide1: "다른 사람과 겹치지 않는",
    guide2: "가장 큰 숫자",
    /** 씬: 고르기 안내 아래 작은 글 */
    guideSub: "시간 안에는 바꿀 수 있어요",
    /** 씬: 고른 숫자 위 이름표 */
    mine: "내 선택",
    /** 씬: 가리기 버튼 (보이는 중 / 가린 중) */
    hide: "가리기",
    show: "보이기",
    /** 씬: 가린 채로 숫자를 바꿨을 때 잠깐 */
    changed: "바꿨어요",
    /** 씬: 공개 중 제목 */
    revealTitle: "숫자 공개",
    /** 씬: 고르지 않은 사람의 카드 */
    none: "없음",
    /** 씬: 겹친 카드 아래 띠. 라운드 결과에서도 "7 · 겹침"으로 쓴다 (resultText eliminatedLabel) */
    eliminatedLabel: "겹침",
    /** 라운드 결과: 고르지 않음 (resultText noPlayLabel) */
    noPlayLabel: "고르지 않음",
    /** 씬: 공개 끝 제목 (name = 1등 닉네임) */
    winner: "{name} 1등",
    /** 씬: 공개 끝 제목 아래 (n = 1등 숫자) */
    winnerSub: "혼자 고른 가장 큰 숫자 {n}",
    /** 씬: 모두 겹치거나 아무도 고르지 않았을 때 */
    noWinner: "1등 없음",
  },
  en: {
    name: "Unique Pick",
    howTo:
      "Pick the biggest number nobody else picks. You can change it until time runs out\nTap or click a number to pick, Hide button to cover\nKeyboard: ← → to pick, Space to hide",
    guide1: "The biggest number",
    guide2: "nobody else picks",
    guideSub: "You can change it until time runs out",
    mine: "My pick",
    hide: "Hide",
    show: "Show",
    changed: "Changed",
    revealTitle: "Reveal",
    none: "None",
    eliminatedLabel: "Taken",
    noPlayLabel: "No pick",
    winner: "{name} wins",
    winnerSub: "Biggest unique number: {n}",
    noWinner: "No winner",
  },
} as const;

export type UniquePickText = keyof (typeof i18n)["ko"];
