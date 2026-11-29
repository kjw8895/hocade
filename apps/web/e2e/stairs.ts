// E2E 공용: 인내의 계단 캐릭터를 목표 x로 걸리고 점프시킨다 (dev-patience-stairs·patience-stairs).
// 부하가 걸리면 브라우저 타이머가 늦게 불려 한 틱에 여러 걸음을 몰아 진행한다 (laneNet·localLaneLoop 따라잡기).
// Playwright 쪽에서 상태를 돌아가며 보면 "가까워진 순간"을 지나쳐 버리므로, 페이지 안에서 매번 몸을 보고
// 그 자리에서 키를 뗀다. 몰아 진행해 지나쳤으면 반대로 다시 걷는다 (시간이 아니라 상태로 판단)
import { expect, type Page } from "@playwright/test";

/** 어느 몸을 볼지: 혼자 플레이 데모의 내 몸, 또는 방에서 그 사람 몸 (화면이 그리는 스냅샷, 내 몸은 예측) */
export type Who = { dev: true } | { me: string };

interface Body {
  x: number;
  y: number;
  on: number | null;
}

declare global {
  interface Window {
    __stairsBody?: () => Body | undefined;
  }
}

/** 페이지 안에 몸을 읽는 함수를 단다 */
async function install(page: Page, who: Who) {
  await page.evaluate((w) => {
    window.__stairsBody = () => {
      const h = window.__hocade;
      if ("dev" in w) return (h?.patienceStairs?.() as { body: Body } | undefined)?.body;
      return (h?.lastSnap?.() as { bodies: Record<string, Body> } | undefined)?.bodies[w.me];
    };
  }, who);
}

export async function bodyOf(page: Page, who: Who): Promise<Body> {
  await install(page, who);
  return (await page.evaluate(() => window.__stairsBody!()))!;
}

/** 키를 뗄 조건: 목표 x 이상, 이하, 바닥을 떠남 */
type Until = "ge" | "le" | "offFloor";

/** 키를 누르고 페이지 안에서 몸을 보다가 조건이 맞으면 그 자리에서 뗀다 (최대 timeoutMs) */
async function holdUntil(page: Page, code: string, until: Until, x: number, timeoutMs = 8000) {
  await page.evaluate(
    ({ code, until, x, timeoutMs }) =>
      new Promise<void>((resolve) => {
        const ok = (b: { x: number; on: number | null }) =>
          until === "ge" ? b.x >= x : until === "le" ? b.x <= x : b.on !== -1;
        const t0 = performance.now();
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        const loop = () => {
          const b = window.__stairsBody!();
          if ((b && ok(b)) || performance.now() - t0 > timeoutMs) {
            window.dispatchEvent(new KeyboardEvent("keyup", { code }));
            resolve();
          } else setTimeout(loop, 0);
        };
        loop();
      }),
    { code, until, x, timeoutMs },
  );
}

/** 목표 x에서 within 안으로 걸어간다. 몰아 진행해 지나쳤으면 반대로 다시 (최대 8번) */
export async function walkTo(page: Page, who: Who, x: number, within = 0.5) {
  await install(page, who);
  for (let k = 0; k < 8; k++) {
    // 뗀 키가 다음 걸음에 반영돼 멈출 때까지 기다렸다 본다
    await page.waitForTimeout(150);
    const b = await bodyOf(page, who);
    if (Math.abs(b.x - x) <= within) return;
    const right = b.x < x;
    await holdUntil(
      page,
      right ? "ArrowRight" : "ArrowLeft",
      right ? "ge" : "le",
      right ? x - 0.2 : x + 0.2,
    );
  }
  expect(Math.abs((await bodyOf(page, who)).x - x)).toBeLessThanOrEqual(within);
}

/**
 * 제자리에서 점프해 발판 index에 올라선다. 누르고 있으면 착지하자마자 다시 뛰므로, 바닥을 떠나면(공중이거나
 * 몰아 진행해 벌써 올라섰거나) 그 자리에서 떼고 착지를 기다린다
 */
export async function jumpOnto(page: Page, who: Who, index: number, y: number) {
  await install(page, who);
  await holdUntil(page, "Space", "offFloor", 0, 5000);
  await expect
    .poll(async () => bodyOf(page, who), { timeout: 10_000 })
    .toMatchObject({ on: index, y });
}
