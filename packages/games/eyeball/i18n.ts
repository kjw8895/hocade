// 눈대중 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-26 사용자 결정 (SPEC Q149). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "눈대중",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "점 개수, 도착 지점, 각도, 비율을 눈대중으로 맞히기\n끌어서 고르고 제출 버튼 누르기, 제출 전에는 바꾸기 가능\n키보드: 숫자 키와 Enter, 나머지는 마우스로 끌기\n터치: 숫자패드, 화면 끌기\n네 단계 평균이 가장 정확하면 1등",
    /** 라운드 시작 전 빨간 안내 (lobby gameIntro note, 난이도가 normal 하나라 늘 보인다) */
    "note.normal": "점은 3초만 보여요",
    /** 라운드 결과 점수 단위 (resultText pointsLabel, value는 소수 한 자리) */
    pointsLabel: "{value}%",
    /** 씬: 단계별 문제 */
    "prompt.watch": "점이 몇 개인지 보기",
    "prompt.dots": "점은 몇 개였을까요?",
    "prompt.landing": "공이 떨어질 곳은?",
    "prompt.angle.cw": "시계 방향으로 {value}°",
    "prompt.angle.ccw": "시계 반대 방향으로 {value}°",
    "prompt.ratio": "왼쪽 끝에서 {value}%",
    /** 씬: 단계별 조작 안내 */
    "hint.watch": "곧 사라져요",
    "hint.dots": "숫자를 적고 ✓ 누르기",
    "hint.landing": "바닥 선 위를 끌어 고르기",
    "hint.angle": "점선에서 막대를 끌어 돌리기",
    "hint.ratio": "왼쪽 끝의 표시를 끌어 옮기기",
    ready: "준비",
    submit: "제출",
    /** 씬: 낸 뒤 정답을 기다리는 동안 (n = 낸 사람 수) */
    sent: "제출 완료",
    count: "{n} / {total}명 제출",
    /** 씬: 정답 공개. 점수는 pointsLabel을 쓴다 */
    "answer.dots": "정답 {answer}개, 내 답 {mine}개",
    "answer.landing": "{error}% 빗나감",
    "answer.angle": "정답 {answer}°, 내 답 {mine}°",
    "answer.ratio": "정답 {answer}%, 내 답 {mine}%",
    "answer.none": "시간 안에 못 냈어요",
    "answer.dotsNone": "정답 {answer}개, 시간 안에 못 냈어요",
  },
  en: {
    name: "Eyeball It",
    howTo:
      "Judge a dot count, a landing spot, an angle and a ratio by eye\nDrag to choose, then press Submit. You can adjust until you submit\nKeyboard: number keys and Enter, drag the rest with the mouse\nTouch: number pad and drag\nBest average over four stages wins",
    "note.normal": "Dots show for only 3 seconds",
    pointsLabel: "{value}%",
    "prompt.watch": "How many dots?",
    "prompt.dots": "How many dots were there?",
    "prompt.landing": "Where will the ball land?",
    "prompt.angle.cw": "{value}° clockwise",
    "prompt.angle.ccw": "{value}° counterclockwise",
    "prompt.ratio": "{value}% from the left end",
    "hint.watch": "They vanish soon",
    "hint.dots": "Type a number and press ✓",
    "hint.landing": "Drag along the ground line",
    "hint.angle": "Drag the arm away from the dashed line",
    "hint.ratio": "Drag the marker from the left end",
    ready: "Ready",
    submit: "Submit",
    sent: "Submitted",
    count: "{n} / {total} submitted",
    "answer.dots": "Answer {answer}, you said {mine}",
    "answer.landing": "Off by {error}%",
    "answer.angle": "Answer {answer}°, yours {mine}°",
    "answer.ratio": "Answer {answer}%, yours {mine}%",
    "answer.none": "Not submitted in time",
    "answer.dotsNone": "Answer {answer}, not submitted in time",
  },
} as const;

export type EyeballText = keyof (typeof i18n)["ko"];
