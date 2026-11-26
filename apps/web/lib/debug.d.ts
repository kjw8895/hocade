// 데모 페이지(app/dev/*)와 방 화면이 E2E 테스트에 노출하는 디버그 훅
export {};

declare global {
  interface Window {
    __hocade?: {
      activeGameCount?: () => number;
      pokeOut?: () => unknown;
      gugudan?: () => unknown;
      leftRight?: () => unknown;
      /** B형 라운드에서 마지막으로 씬에 넘긴 스냅샷 (M4-5). 라운드가 끝나면 지워진다 */
      lastSnap?: () => unknown;
    };
  }
}
