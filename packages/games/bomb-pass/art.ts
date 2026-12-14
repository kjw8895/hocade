// 폭탄 돌리기 아트 (docs/ART.md). 캐릭터는 미로탈출과 같다: 도형·포즈는 @hocade/shared/art 공용이고,
// 여기서는 이 게임이 쓰는 포즈(서기·걷기·만세·휘청·주저앉기)의 시트 배치만 만든다. 바닥·폭탄·폭발은 씬이 도형으로 그린다.
// 주저앉기(slump)는 터진 사람만 쓰므로 그을린 모습(검댕 얼룩 + 부스스한 머리털)을 그림에 구워 넣는다.
// 얼굴은 그리지 않는다 (SPEC Q26, M5-106·Q140)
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

/** 이 게임이 쓰는 포즈 (위에서 보는 무대라 점프는 없다). stun·slump는 터질 때 (M5-106) */
export const POSES = ["idle", "walk", "cheer", "stun", "slump"] as const satisfies readonly Pose[];
export type BombPassPose = (typeof POSES)[number];

export const frameName = (color: number, pose: BombPassPose) => `p${color}-${pose}`;

/** 외곽선까지 포함한 그림 범위 (art.test.ts) */
export const figureExtent = (pose: BombPassPose) => shapeExtent(figure(pose).shapes);

/** 그을림: 검댕이 번진 자국(작은 원 몇 개를 겹친 얼룩)과 머리 위로 삐죽한 머리털 (slump 그림 좌표, 머리 가운데 60·70) */
const SOOT = "#2b2622";
const SMUDGES = [
  [50, 62],
  [72, 80],
  [40, 104],
  [58, 116],
  [76, 127],
] as const;
export const soot = () =>
  SMUDGES.map(([x, y]) =>
    (
      [
        [0, 0, 5],
        [5, 2, 3.5],
        [-4, 3, 3],
        [2, -4, 2.5],
      ] as const
    )
      .map(
        ([dx, dy, r]) =>
          `<circle cx="${x + dx}" cy="${y + dy}" r="${r}" fill="${SOOT}" opacity="0.4"/>`,
      )
      .join(""),
  ).join("") +
  (
    [
      [48, 54, 42, 44],
      [56, 49, 55, 38],
      [64, 49, 68, 39],
      [72, 54, 80, 46],
    ] as const
  )
    .map(
      ([x1, y1, x2, y2]) =>
        `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${SOOT}" stroke-width="4" stroke-linecap="round"/>`,
    )
    .join("");

const CELL_W = FIGURE_W + SPACING;
const CELL_H = FIGURE_H + SPACING;

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const frames: Frame[] = [];
  const perRow = POSES.length; // 한 줄에 1색 × 포즈 전부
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
        svg: sticker(
          f.shapes,
          color.fill,
          color.shade,
          highlight(f.head.cx, f.head.cy) + (pose === "slump" ? soot() : ""),
          style,
        ),
      });
      i++;
    }
  });
  return render(frames, perRow * CELL_W, Math.ceil(i / perRow) * CELL_H);
}
