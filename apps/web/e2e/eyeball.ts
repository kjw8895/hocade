// E2E 공용: 눈대중 캔버스에서 값 고르기·제출 (dev-eyeball, eyeball, screenshots). 자리는 씬과 같은 layout.ts로 계산한다
import type { Page } from "@playwright/test";
import {
  ANGLE,
  angleRad,
  BUTTON,
  GROUND_Y,
  groundX,
  RATIO,
  ratioLine,
  W,
} from "../../../packages/games/eyeball/layout";
import type { EyeballBoard } from "../../../packages/games/eyeball/rules";

/** 디자인 좌표 → 화면 좌표 */
async function toPage(page: Page) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  return (x: number, y: number) => [box.x + x * scale, box.y + y * scale] as const;
}

/** 도착 지점(1)·각도(2)·비율(3) 단계에서 value가 되는 자리로 끈다. 한 픽셀 안의 오차가 있다 */
export async function dragTo(page: Page, board: EyeballBoard, stage: number, value: number) {
  const at = await toPage(page);
  let from: readonly [number, number];
  let to: readonly [number, number];
  if (stage === 1) {
    from = at(groundX(500), GROUND_Y);
    to = at(groundX(value), GROUND_Y);
  } else if (stage === 2) {
    const a = angleRad(value, board.angle.dir);
    from = at(ANGLE.x - ANGLE.arm, ANGLE.y);
    to = at(ANGLE.x + Math.cos(a) * ANGLE.arm, ANGLE.y + Math.sin(a) * ANGLE.arm);
  } else {
    const { left, width } = ratioLine(board.ratio);
    from = at(left, RATIO.y);
    to = at(left + (width * value) / 1000, RATIO.y);
  }
  await page.mouse.move(...from);
  await page.mouse.down();
  await page.mouse.move(...to, { steps: 5 });
  await page.mouse.up();
}

export async function clickSubmit(page: Page) {
  const at = await toPage(page);
  await page.mouse.click(...at(BUTTON.x, BUTTON.y));
}
