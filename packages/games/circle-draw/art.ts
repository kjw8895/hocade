// 원 그리기 아트 (docs/ART.md, docs/GAMES.md "원 그리기 › 공개"). 캐릭터 도형은 @hocade/shared/art 공용 모양을 따르고,
// 공개에서 판을 머리 위로 드는 포즈(hold)만 여기서 만든다 (공용 포즈에 없다: 두 팔을 곧게 올려 손이 판 아래 모서리에 닿는다).
// 판·왕관은 씬이 도형으로 그린다. 결과 파일은 assets/에 커밋하고, art.test.ts가 이 함수의 출력과 같은지 확인한다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS } from "@hocade/shared";
import {
  ATLAS_STYLE,
  FIGURE_H,
  FIGURE_W,
  highlight,
  render,
  shapeExtent,
  SPACING,
  sticker,
  type Frame,
  type OutlineStyle,
  type Shape,
} from "@hocade/shared/art";

export { FIGURE_H, FIGURE_ORIGIN, FIGURE_W } from "@hocade/shared/art";

/** 판을 든 손의 높이 (프레임 위에서, 손 가운데). 씬이 판 아래 가장자리를 여기에 맞춘다 */
export const HAND_Y = 24;
/** 두 손 사이 거리 (손 가운데끼리) */
export const HAND_SPAN = 52;

const HEAD = { cx: 56, cy: 50 };

/** 판 들기: 서기(idle)의 다리·몸통에 두 팔을 곧게 올린 모양 */
export const HOLD_SHAPES: Shape[] = [
  { t: "limb", x1: 48, y1: 104, x2: 46, y2: 128, w: 16 },
  { t: "limb", x1: 64, y1: 104, x2: 66, y2: 128, w: 16 },
  { t: "ellipse", cx: 45, cy: 130, rx: 9, ry: 6 },
  { t: "ellipse", cx: 68, cy: 130, rx: 9, ry: 6 },
  { t: "ellipse", cx: 56, cy: 88, rx: 21, ry: 26 },
  { t: "limb", x1: 40, y1: 74, x2: 30, y2: HAND_Y + 4, w: 15 },
  { t: "limb", x1: 72, y1: 74, x2: 82, y2: HAND_Y + 4, w: 15 },
  { t: "ellipse", cx: 56 - HAND_SPAN / 2, cy: HAND_Y, rx: 8, ry: 6 },
  { t: "ellipse", cx: 56 + HAND_SPAN / 2, cy: HAND_Y, rx: 8, ry: 6 },
  { t: "circle", cx: HEAD.cx, cy: HEAD.cy, r: 23 },
];

export const frameName = (color: number) => `p${color}-hold`;

/** 외곽선까지 포함한 그림 범위 (art.test.ts) */
export const figureExtent = () => shapeExtent(HOLD_SHAPES);

const CELL_W = FIGURE_W + SPACING;
const CELL_H = FIGURE_H + SPACING;

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const perRow = 6;
  const frames: Frame[] = PLAYER_COLORS.map((color, c) => ({
    name: frameName(c),
    x: (c % perRow) * CELL_W,
    y: Math.floor(c / perRow) * CELL_H,
    w: FIGURE_W,
    h: FIGURE_H,
    svg: sticker(HOLD_SHAPES, color.fill, color.shade, highlight(HEAD.cx, HEAD.cy), style),
  }));
  return render(frames, perRow * CELL_W, Math.ceil(frames.length / perRow) * CELL_H);
}
