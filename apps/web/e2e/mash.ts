import type { Page } from "@playwright/test";

// 연타 게임(달리기) E2E: 브라우저 안 타이머로 스페이스를 everyMs마다 눌렀다 뗀다.
// Playwright에서 한 번씩 누르면 누를 때마다 왕복이 끼어 느린 CI에서 초당 1.4회까지 떨어져 도착하지 못했다
// (2026-12-14 CI, 25초에 36번). 브라우저 안에서 누르면 빠르기가 왕복과 상관없다. 그만둘 때는 돌려받은 함수를 부른다
export async function startMash(page: Page, everyMs: number): Promise<() => Promise<void>> {
  await page.evaluate((ms) => {
    const w = window as unknown as { __mash?: number };
    if (w.__mash !== undefined) clearInterval(w.__mash);
    w.__mash = window.setInterval(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
      // 뗌은 조금 뒤에 (읽기 사이에 눌렀다 뗀 키도 한 번은 눌린 것으로 읽힌다, lib/input/keyboard.ts)
      window.setTimeout(
        () => window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })),
        20,
      );
    }, ms);
  }, everyMs);
  return async () => {
    await page.evaluate(() => {
      const w = window as unknown as { __mash?: number };
      if (w.__mash !== undefined) clearInterval(w.__mash);
      w.__mash = undefined;
    });
  };
}
