// 데모 페이지(app/dev/*)와 방 화면이 E2E 테스트에 노출하는 디버그 훅
export {};

declare global {
  interface Window {
    __hocade?: {
      activeGameCount?: () => number;
      gugudan?: () => unknown;
      cubeCount?: () => unknown;
      /** 구구단·큐브세기 데모: 씬이 답마다 보여 준 정답 여부 (M10-6) */
      feedback?: () => boolean[];
      leftRight?: () => unknown;
      /** 10초세기 데모: 로컬 루프 진행 + 씬이 알린 일(멈춤·숫자 가림) */
      tenSeconds?: () => unknown;
      /** 한 무대형 라운드에서 마지막으로 씬에 넘긴 스냅샷 (M4-5). 라운드가 끝나면 지워진다 */
      lastSnap?: () => unknown;
      /** 판형 공유 판 연결의 서버 판·그릴 판·ack 전 내 수 (SPEC M5-85, GameStage) */
      lastBoard?: () => unknown;
      flags?: () => unknown;
      numberOrder?: () => unknown;
      patienceStairs?: () => unknown;
      rockPaperScissors?: () => unknown;
      maze?: () => unknown;
      oddTile?: () => unknown;
      colorTrap?: () => unknown;
      /** 눈치 숫자 데모: 로컬 루프 진행 + 씬이 알린 공개 진행 (M5-63) */
      uniquePick?: () => unknown;
      /** 방 화면: 이번 라운드 씬이 마지막으로 알린 값 (type별, 눈치 숫자 "reveal"). 라운드가 바뀌면 지워진다 */
      sceneEvent?: (type: string) => unknown;
      blockRoll?: () => unknown;
      tileGrab?: () => unknown;
      pipeConnect?: () => unknown;
      /** 도형 맞추기 데모: 로컬 루프 진행 + 씬이 알린 보관함 방향 (M5-93) */
      shapeFit?: () => unknown;
      /** 오늘의 도전: 로컬 루프 진행 + 판 종류(기록·연습) + 받은 수 (SPEC M10-9) */
      daily?: () => unknown;
      /** 오늘의 도전: 수 하나 넣기 (E2E가 같은 시드로 계산한 정답을 넣는다) */
      dailyMove?: (a: unknown) => void;
      oneStroke?: () => unknown;
      circleDraw?: () => unknown;
      greenLight?: () => unknown;
      bombPass?: () => unknown;
      sprint?: () => unknown;
      eyeball?: () => unknown;
    };
  }
}
