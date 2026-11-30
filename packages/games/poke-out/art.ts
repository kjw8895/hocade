// 여의봉 게임 임시 아트 (SPEC Q22, docs/ART.md). SVG 시트 1장 + Phaser 아틀라스(JSON hash)를 코드로 만든다.
// 캐릭터 도형·포즈는 게임이 함께 쓰므로 @hocade/shared/art에 있다 (M5-16). 여기에는 여의봉 전용(허수아비·
// 여의봉·스턴 별·그림자)과 시트 배치만 둔다.
// 결과 파일은 assets/에 커밋하고, art.test.ts가 이 함수의 출력과 같은지 확인한다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS, STICKER } from "@hocade/shared";
import {
  ATLAS_STYLE,
  FIGURE_H,
  FIGURE_W,
  figure,
  highlight,
  POKE_HAND,
  render,
  shapeExtent,
  SPACING,
  sticker,
  type Figure,
  type Frame,
  type OutlineStyle,
  type Pose,
  type Shape,
} from "@hocade/shared/art";
import { DEFAULT_CONFIG } from "./rules";

// 씬이 쓰는 기준점은 공용 모듈 것을 그대로 내보낸다
export { FIGURE_H, FIGURE_ORIGIN, FIGURE_W, POKE_HAND } from "@hocade/shared/art";
/** 여의봉이 쓰는 포즈 (공용 포즈 중 jump는 쓰지 않는다 — 아틀라스가 커지지 않게) */
export const POSES = ["idle", "walk", "poke", "stun", "cheer"] as const satisfies readonly Pose[];

/** 1 무대 단위 = 120px (캐릭터 판정 반지름 0.4 → 48px). 화면 배율은 씬이 정한다 */
export const PX_PER_UNIT = 120;

/** 허수아비: 같은 체형, 두 팔을 옆으로 벌린 자세 + 바느질 자국 */
function dummyFigure(stunned: boolean): Figure {
  const tilt = stunned ? -10 : 0;
  const hx = stunned ? 50 : 56;
  const shapes: Shape[] = [
    { t: "limb", x1: 52, y1: 104, x2: 52, y2: 130, w: 14 },
    { t: "limb", x1: 60, y1: 104, x2: 60, y2: 130, w: 14 },
    { t: "ellipse", cx: 56, cy: 132, rx: 14, ry: 5 },
    { t: "ellipse", cx: 56, cy: 88, rx: 21, ry: 26, rot: tilt },
    { t: "limb", x1: 36, y1: 74, x2: 20, y2: stunned ? 82 : 72, w: 14 },
    { t: "limb", x1: 76, y1: 74, x2: 92, y2: stunned ? 64 : 72, w: 14 },
    { t: "circle", cx: hx, cy: 44, r: 23 },
  ];
  return { shapes, head: { cx: hx, cy: 44 } };
}

const stitches = (cx: number, cy: number) => {
  const s = STICKER.dummyShade;
  return (
    `<path d="M${cx - 12} ${cy} L${cx + 12} ${cy}" stroke="${s}" stroke-width="3" stroke-linecap="round"/>` +
    [-8, 0, 8]
      .map(
        (o) =>
          `<path d="M${cx + o} ${cy - 5} L${cx + o} ${cy + 5}" stroke="${s}" stroke-width="3" stroke-linecap="round"/>`,
      )
      .join("")
  );
};

function staff(w: number, h: number): string {
  const r = h / 2;
  return [
    `<rect x="0" y="0" width="${w}" height="${h}" rx="${r}" fill="${STICKER.outline}"/>`,
    `<rect x="3" y="3" width="${w - 6}" height="${h - 6}" rx="${r - 3}" fill="${STICKER.staffShade}"/>`,
    `<rect x="3" y="3" width="${w - 6}" height="${h - 10}" rx="${r - 5}" fill="${STICKER.staff}"/>`,
    `<rect x="${w - 22}" y="3" width="8" height="${h - 6}" fill="#c0392b"/>`,
    `<rect x="14" y="3" width="8" height="${h - 6}" fill="#c0392b"/>`,
  ].join("");
}

function star(cx: number, cy: number, r: number): string {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
  });
  return `<polygon points="${pts.join(" ")}" fill="#ffd93b" stroke="${STICKER.outline}" stroke-width="2.5" stroke-linejoin="round"/>`;
}

/** 외곽선까지 포함한 그림 범위 (프레임 밖으로 넘치면 옆 프레임에 번진다, art.test.ts) */
export function figureExtent(kind: Pose | "dummy-idle" | "dummy-stun") {
  const f = kind.startsWith("dummy") ? dummyFigure(kind === "dummy-stun") : figure(kind as Pose);
  return shapeExtent(f.shapes);
}

// ── 시트 ────────────────────────────────────────────────

const PX_PER_HAND = -POKE_HAND.y / DEFAULT_CONFIG.handHeight;
const SHADOW_RX = +(DEFAULT_CONFIG.hurtHalfWidth * PX_PER_HAND).toFixed(1);
const SHADOW_RY = +(DEFAULT_CONFIG.hurtBottom * PX_PER_HAND).toFixed(1);

const CELL_W = FIGURE_W + SPACING;
const CELL_H = FIGURE_H + SPACING;

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const { frames, width, height } = buildFrames(style);
  return render(frames, width, height);
}

/** 프레임 목록 (목업·미리보기에서도 쓴다) */
export function buildFrames(style: OutlineStyle = ATLAS_STYLE): {
  frames: Frame[];
  width: number;
  height: number;
} {
  const frames: Frame[] = [];
  const perRow = 10; // 한 줄에 2색 × 5포즈

  let i = 0;
  PLAYER_COLORS.forEach((color, c) => {
    for (const pose of POSES) {
      const f = figure(pose);
      frames.push({
        name: `p${c}-${pose}`,
        x: (i % perRow) * CELL_W,
        y: Math.floor(i / perRow) * CELL_H,
        w: FIGURE_W,
        h: FIGURE_H,
        svg: sticker(f.shapes, color.fill, color.shade, highlight(f.head.cx, f.head.cy), style),
      });
      i++;
    }
  });

  const extraY = Math.ceil(i / perRow) * CELL_H;
  (["idle", "stun"] as const).forEach((pose, k) => {
    const f = dummyFigure(pose === "stun");
    frames.push({
      name: `dummy-${pose}`,
      x: k * CELL_W,
      y: extraY,
      w: FIGURE_W,
      h: FIGURE_H,
      svg: sticker(
        f.shapes,
        STICKER.dummy,
        STICKER.dummyShade,
        stitches(56, 88) + stitches(f.head.cx, f.head.cy),
        style,
      ),
    });
  });
  frames.push({
    name: "shadow",
    x: 2 * CELL_W,
    y: extraY,
    w: FIGURE_W,
    h: 32,
    // 그림자 = 맞는 범위의 아래쪽 (규칙 hurtHalfWidth·hurtBottom을 손 높이 기준 px로)
    svg: `<ellipse cx="${FIGURE_W / 2}" cy="16" rx="${SHADOW_RX}" ry="${SHADOW_RY}" fill="${STICKER.shadow}"/>`,
  });
  frames.push({
    name: "stars",
    x: 2 * CELL_W,
    y: extraY + 40,
    w: 96,
    h: 40,
    svg: star(18, 22, 14) + star(48, 16, 12) + star(78, 22, 14),
  });
  // 여의봉: 규칙의 길이(staffLength 단위)만큼. 씬이 늘어나는 정도에 맞춰 가로로 줄여 그린다
  const staffW = DEFAULT_CONFIG.staffLength * PX_PER_UNIT;
  frames.push({
    name: "staff",
    x: 3 * CELL_W,
    y: extraY,
    w: staffW,
    h: 24,
    svg: staff(staffW, 24),
  });

  return { frames, width: perRow * CELL_W, height: extraY + FIGURE_H };
}
