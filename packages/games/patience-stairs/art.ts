// 인내의 계단 아트 (docs/ART.md, SPEC M5-31). 캐릭터는 여의봉 캐릭터 그대로이고 도형·포즈는 @hocade/shared/art 공용이다.
// 여기서는 이 게임이 쓰는 포즈(서기·걷기·점프·만세)의 시트 배치만 만든다. 발판·배경은 씬이 도형으로 그린다.
// 결과 파일은 assets/에 커밋하고, art.test.ts가 이 함수의 출력과 같은지 확인한다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS } from "@hocade/shared";
import {
  ATLAS_STYLE,
  FIGURE_H,
  FIGURE_W,
  figure,
  highlight,
  render,
  shapeExtent,
  SPACING,
  sticker,
  type Frame,
  type OutlineStyle,
  type Pose,
} from "@hocade/shared/art";

export { FIGURE_H, FIGURE_ORIGIN, FIGURE_W } from "@hocade/shared/art";

/** 이 게임이 쓰는 포즈 (찌르기·스턴은 없다) */
export const POSES = ["idle", "walk", "jump", "cheer"] as const satisfies readonly Pose[];
export type StairsPose = (typeof POSES)[number];

/** 1 무대 단위 = 120px (여의봉과 같다: 몸 반지름 0.4 → 48px). 화면 배율은 씬이 정한다 */
export const PX_PER_UNIT = 120;

export const frameName = (color: number, pose: StairsPose) => `p${color}-${pose}`;

/** 외곽선까지 포함한 그림 범위 (art.test.ts) */
export const figureExtent = (pose: StairsPose) => shapeExtent(figure(pose).shapes);

const CELL_W = FIGURE_W + SPACING;
const CELL_H = FIGURE_H + SPACING;

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const frames: Frame[] = [];
  const perRow = 8; // 한 줄에 2색 × 4포즈
  let i = 0;
  PLAYER_COLORS.forEach((color, c) => {
    for (const pose of POSES) {
      const f = figure(pose);
      frames.push({
        name: frameName(c, pose),
        x: (i % perRow) * CELL_W,
        y: Math.floor(i / perRow) * CELL_H,
        w: FIGURE_W,
        h: FIGURE_H,
        svg: sticker(f.shapes, color.fill, color.shade, highlight(f.head.cx, f.head.cy), style),
      });
      i++;
    }
  });
  return render(frames, perRow * CELL_W, Math.ceil(i / perRow) * CELL_H);
}
