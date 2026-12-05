// 파이프 연결 문구. 일본어는 보류 (SPEC Q5). 이름은 2026-12-05 사용자 결정 (SPEC Q125). 화면 문구에 엠대시를 쓰지 않는다 (CLAUDE.md)
export const i18n = {
  ko: {
    name: "파이프 연결",
    /** 조작법. 라운드 시작 전 설명과 소개 페이지에 나온다 (M3-10, M6-16) */
    howTo:
      "타일을 눌러 돌리기. 누를 때마다 시계 방향으로 90도\n시작 관에서 끝 관까지 먼저 이으면 1등\n같은 시간이면 공동 순위",
    /** 라운드 결과: 시간 안에 못 이음 (resultText noPlayLabel) */
    noPlayLabel: "못 이었어요",
    /** 씬: 이었을 때 큰 글 */
    connected: "연결!",
    /** 씬: 연결 글 아래 (time = "12.34") */
    connectedSub: "{time}초",
    /** 씬: 이은 뒤 기다리는 동안 */
    waiting: "다른 사람을 기다리는 중",
  },
  en: {
    name: "Pipe Connect",
    howTo:
      "Tap a tile to turn it 90° clockwise\nFirst to link the start pipe to the end pipe wins\nEqual times share the rank",
    noPlayLabel: "Not connected",
    connected: "Connected!",
    connectedSub: "{time}s",
    waiting: "Waiting for others",
  },
} as const;

export type PipeConnectText = keyof (typeof i18n)["ko"];
