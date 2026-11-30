// E2E 공용: 미로탈출 캐릭터를 곧게 걸려 벽 앞에 세우고, 벽을 부수고, 지나가게 한다 (dev-maze·maze).
// 부하가 걸리면 걸음을 몰아 진행하므로, 페이지 안에서 매번 몸을 보고 그 자리에서 키를 뗀다 (e2e/stairs.ts와 같은 방식).
// 시간이 아니라 상태로 판단한다
import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { expect, type Page } from "@playwright/test";

const { rules } = games["maze"];

/** 어느 몸을 볼지: 혼자 플레이 데모의 내 몸, 또는 방에서 그 사람 몸 (화면이 그리는 스냅샷, 내 몸은 예측) */
export type Who = { dev: true } | { me: string };

export interface MazeBodyView {
  x: number;
  y: number;
  fx: number;
  fy: number;
  breaks: number;
}

declare global {
  interface Window {
    __mazeBody?: () => MazeBodyView | undefined;
  }
}

/**
 * 시작 칸에서 오른쪽 또는 위로 곧게 가다 처음 만나는 **안쪽** 벽 (방은 홀수 좌표라 그 벽 너머는 늘 방이다).
 * 그런 벽이 없으면(두 방향 모두 바깥 테두리까지 뚫림 — 완전 미로에서는 거의 없다) 실패한다
 */
export function planBreak(seed: number) {
  const world = rules.world(createRng(seed), rules.config("normal"));
  const wall = (x: number, y: number) => world.cells[y * world.width + x] === 1;
  const inner = (x: number, y: number) =>
    x > 0 && y > 0 && x < world.width - 1 && y < world.height - 1;
  const { x: sx, y: sy } = world.start;
  for (const d of [
    { key: "ArrowRight", dx: 1, dy: 0 },
    { key: "ArrowUp", dx: 0, dy: -1 },
  ]) {
    let x = sx + d.dx;
    let y = sy + d.dy;
    while (!wall(x, y)) {
      x += d.dx;
      y += d.dy;
    }
    if (inner(x, y)) return { ...d, wall: { x, y }, cell: y * world.width + x };
  }
  throw new Error(`seed ${seed}: 시작에서 곧게 가서 닿는 안쪽 벽이 없다`);
}
export type BreakPlan = ReturnType<typeof planBreak>;

async function install(page: Page, who: Who) {
  await page.evaluate((w) => {
    window.__mazeBody = () => {
      const h = window.__hocade;
      if ("dev" in w) return (h?.maze?.() as { body: MazeBodyView } | undefined)?.body;
      return (h?.lastSnap?.() as { bodies: Record<string, MazeBodyView> } | undefined)?.bodies[
        w.me
      ];
    };
  }, who);
}

export async function bodyOf(page: Page, who: Who): Promise<MazeBodyView> {
  await install(page, who);
  return (await page.evaluate(() => window.__mazeBody!()))!;
}

/** 키를 누르고 페이지 안에서 몸을 보다가 (축 값 × 부호) ≥ target이 되면 그 자리에서 뗀다 (최대 timeoutMs) */
async function holdUntil(
  page: Page,
  who: Who,
  code: string,
  axis: "x" | "y",
  sign: number,
  target: number,
  timeoutMs = 10_000,
) {
  await install(page, who);
  await page.evaluate(
    ({ code, axis, sign, target, timeoutMs }) =>
      new Promise<void>((resolve) => {
        const t0 = performance.now();
        window.dispatchEvent(new KeyboardEvent("keydown", { code }));
        const loop = () => {
          const b = window.__mazeBody!();
          if ((b && b[axis] * sign >= target * sign) || performance.now() - t0 > timeoutMs) {
            window.dispatchEvent(new KeyboardEvent("keyup", { code }));
            resolve();
          } else setTimeout(loop, 0);
        };
        loop();
      }),
    { code, axis, sign, target, timeoutMs },
  );
}

const axisOf = (p: BreakPlan) => (p.dx !== 0 ? "x" : "y");
const signOf = (p: BreakPlan) => p.dx + p.dy;
const wallAt = (p: BreakPlan) => (p.dx !== 0 ? p.wall.x : p.wall.y);

/** 벽 앞까지 곧게 걷는다: 몸이 벽 면에서 0.6칸 안 (부술 수 있는 거리) */
export async function walkToWall(page: Page, who: Who, plan: BreakPlan) {
  const axis = axisOf(plan);
  const sign = signOf(plan);
  // 벽 면 = 벽 가운데 − 0.5칸. 몸 반지름 0.3 + 하위 걸음 여유
  const stop = wallAt(plan) - sign * 0.9;
  await holdUntil(page, who, plan.key, axis, sign, stop);
  await expect
    .poll(async () => (await bodyOf(page, who))[axis] * sign)
    .toBeGreaterThanOrEqual(stop * sign);
}

/** 스페이스로 벽을 부순다 (남은 횟수가 0이 될 때까지 본다) */
export async function breakWall(page: Page, who: Who) {
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
    // 누른 순간이 걸음에 들어가도록 한 프레임 뒤에 뗀다 (짧은 탭도 래치되지만 확실하게)
    requestAnimationFrame(() =>
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" })),
    );
  });
  await expect.poll(async () => (await bodyOf(page, who)).breaks, { timeout: 10_000 }).toBe(0);
}

/** 그 벽 자리를 지나 벽 너머 방까지 간다 */
export async function walkThrough(page: Page, who: Who, plan: BreakPlan) {
  const axis = axisOf(plan);
  const sign = signOf(plan);
  const beyond = wallAt(plan) + sign * 0.6;
  await holdUntil(page, who, plan.key, axis, sign, beyond);
  expect((await bodyOf(page, who))[axis] * sign).toBeGreaterThanOrEqual(beyond * sign);
}
