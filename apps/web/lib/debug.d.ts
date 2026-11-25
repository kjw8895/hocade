// 데모 페이지(app/dev/*)가 E2E 테스트에 노출하는 디버그 훅
export {};

declare global {
  interface Window {
    __hocade?: {
      activeGameCount?: () => number;
      pokeOut?: () => unknown;
      gugudan?: () => unknown;
    };
  }
}
