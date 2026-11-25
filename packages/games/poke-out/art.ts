// 여의봉 게임 임시 아트 (SPEC Q22, docs/ART.md). SVG 시트 1장 + Phaser 아틀라스(JSON hash)를 코드로 만든다.
// 캐릭터는 "둥근 큰 머리, 얼굴 없음, 짧고 뭉툭한 팔다리"의 서 있는 사람 모양, 테두리 없음 (SPEC Q26). 기본 방향은 오른쪽.
// 결과 파일은 assets/에 커밋하고, art.test.ts가 이 함수의 출력과 같은지 확인한다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS, STICKER } from "@hocade/shared";
import { DEFAULT_CONFIG } from "./rules";

/** 1 무대 단위 = 120px (캐릭터 판정 반지름 0.4 → 48px). 화면 배율은 씬이 정한다 */
export const PX_PER_UNIT = 120;

/** 캐릭터 프레임 크기 */
export const FIGURE_W = 112;
export const FIGURE_H = 148;
/** 발 위치 = 월드 좌표의 캐릭터 중심. 씬은 스프라이트 origin을 여기에 맞춘다 */
const FOOT_Y = 134;
export const FIGURE_ORIGIN = { x: 0.5, y: FOOT_Y / FIGURE_H } as const;
/** 찌르기 포즈에서 손 위치 (발 기준 px). 여의봉을 여기서부터 그린다 */
export const POKE_HAND = { x: 38, y: -62 } as const;

export const POSES = ["idle", "walk", "poke", "stun", "cheer"] as const;
export type Pose = (typeof POSES)[number];

// ── 도형 ────────────────────────────────────────────────

type Shape =
  | { t: "circle"; cx: number; cy: number; r: number }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot?: number }
  | { t: "limb"; x1: number; y1: number; x2: number; y2: number; w: number };

const OUTLINE = 12; // 외곽선 두께 (양쪽 합)
const RIM = 6; // 흰 테두리 두께 (양쪽 합)

/** 한 겹 그리기. grow만큼 도형을 키우고(dx, dy)만큼 옮긴다 */
function layer(shapes: Shape[], color: string, grow: number, dx = 0, dy = 0): string {
  return shapes
    .map((s) => {
      if (s.t === "limb") {
        const w = Math.max(1, s.w + grow);
        return `<line x1="${s.x1 + dx}" y1="${s.y1 + dy}" x2="${s.x2 + dx}" y2="${s.y2 + dy}" stroke="${color}" stroke-width="${w}" stroke-linecap="round"/>`;
      }
      const g = grow / 2;
      if (s.t === "circle") {
        return `<circle cx="${s.cx + dx}" cy="${s.cy + dy}" r="${Math.max(1, s.r + g)}" fill="${color}"/>`;
      }
      const rot = s.rot ? ` transform="rotate(${s.rot} ${s.cx + dx} ${s.cy + dy})"` : "";
      return `<ellipse cx="${s.cx + dx}" cy="${s.cy + dy}" rx="${Math.max(1, s.rx + g)}" ry="${Math.max(1, s.ry + g)}" fill="${color}"${rot}/>`;
    })
    .join("");
}

/** 겹쳐 그리기: (외곽선) → (흰 테두리) → 음영 → 몸통. 괄호는 style에 따라 생략(왼쪽 위로 살짝 옮겨 오른쪽 아래에 음영이 보이게) */
/** 테두리 방식: dark=흰 테두리+검은 외곽선, tone=흰 테두리+같은 계열 진한 외곽선, rim=흰 테두리만, none=없음 */
export type OutlineStyle = "dark" | "tone" | "rim" | "none";

/** 캐릭터는 테두리 없이 음영·하이라이트·그림자로만 표현한다 (SPEC Q26). 다른 방식은 비교용 */
export const ATLAS_STYLE: OutlineStyle = "none";

/** #rrggbb를 검정 쪽으로 k(0~1)만큼 섞는다 */
function darken(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) =>
    Math.round(v * (1 - k))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

function sticker(
  shapes: Shape[],
  fill: string,
  shade: string,
  extra = "",
  style: OutlineStyle = "dark",
): string {
  const outline =
    style === "dark" ? STICKER.outline : style === "tone" ? darken(shade, 0.45) : undefined;
  return (
    (outline ? layer(shapes, outline, OUTLINE + RIM) : "") +
    (style !== "none" ? layer(shapes, STICKER.rim, RIM) : "") +
    layer(shapes, shade, 0) +
    layer(shapes, fill, -4, -1.5, -2) +
    extra
  );
}

const highlight = (cx: number, cy: number) =>
  `<ellipse cx="${cx - 8}" cy="${cy - 10}" rx="8" ry="5" fill="#ffffff" opacity="0.6" transform="rotate(-30 ${cx - 8} ${cy - 10})"/>`;

interface Figure {
  shapes: Shape[];
  head: { cx: number; cy: number };
}

/** 포즈별 몸 모양. 뒤쪽 팔·다리 → 몸통 → 앞쪽 팔·다리 → 머리 순서로 쌓는다 */
function figure(pose: Pose): Figure {
  const limb = (x1: number, y1: number, x2: number, y2: number, w = 15): Shape => ({
    t: "limb",
    x1,
    y1,
    x2,
    y2,
    w,
  });
  const foot = (cx: number, cy: number): Shape => ({ t: "ellipse", cx, cy, rx: 9, ry: 6 });
  const torso = (cx: number, rot = 0): Shape => ({
    t: "ellipse",
    cx,
    cy: 88,
    rx: 21,
    ry: 26,
    rot,
  });
  const head = (cx: number, cy: number): Shape => ({ t: "circle", cx, cy, r: 23 });

  switch (pose) {
    case "idle":
      return {
        shapes: [
          limb(48, 104, 46, 128, 16),
          limb(64, 104, 66, 128, 16),
          foot(45, 130),
          foot(68, 130),
          torso(56),
          limb(39, 74, 27, 100),
          limb(73, 74, 85, 100),
          head(58, 42),
        ],
        head: { cx: 58, cy: 42 },
      };
    case "walk":
      return {
        shapes: [
          limb(50, 104, 38, 126, 16),
          foot(36, 128),
          torso(57, 4),
          limb(64, 104, 74, 124, 16),
          foot(78, 125),
          limb(40, 74, 32, 98),
          limb(74, 74, 88, 92),
          head(60, 42),
        ],
        head: { cx: 60, cy: 42 },
      };
    case "poke":
      // 몸을 오른쪽으로 숙이고 두 팔을 앞으로 쭉 뻗는다 (손 = POKE_HAND)
      return {
        shapes: [
          limb(50, 104, 42, 128, 16),
          foot(40, 130),
          limb(66, 104, 72, 128, 16),
          foot(75, 130),
          limb(68, 76, 92, 70),
          torso(60, 10),
          limb(70, 80, 94, 72),
          head(66, 44),
        ],
        head: { cx: 66, cy: 44 },
      };
    case "stun":
      // 휘청: 몸이 기울고 팔이 흐느적거린다
      return {
        shapes: [
          limb(48, 104, 52, 128, 16),
          limb(64, 104, 72, 126, 16),
          foot(52, 130),
          foot(76, 128),
          torso(54, -12),
          limb(38, 76, 22, 70),
          limb(70, 72, 84, 52),
          head(48, 44),
        ],
        head: { cx: 48, cy: 44 },
      };
    case "cheer":
      // 만세: 두 팔을 V자로 높이 (결과 화면 1위)
      return {
        shapes: [
          limb(48, 104, 44, 128, 16),
          limb(64, 104, 68, 128, 16),
          foot(43, 130),
          foot(70, 130),
          torso(56),
          limb(40, 72, 24, 42),
          limb(72, 72, 88, 42),
          { t: "ellipse", cx: 23, cy: 38, rx: 8, ry: 6, rot: -40 },
          { t: "ellipse", cx: 89, cy: 38, rx: 8, ry: 6, rot: 40 },
          head(56, 46),
        ],
        head: { cx: 56, cy: 46 },
      };
  }
}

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
  const pad = (OUTLINE + RIM) / 2;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const add = (x: number, y: number, r: number) => {
    minX = Math.min(minX, x - r - pad);
    minY = Math.min(minY, y - r - pad);
    maxX = Math.max(maxX, x + r + pad);
    maxY = Math.max(maxY, y + r + pad);
  };
  for (const s of f.shapes) {
    if (s.t === "limb") {
      add(s.x1, s.y1, s.w / 2);
      add(s.x2, s.y2, s.w / 2);
    } else if (s.t === "circle") add(s.cx, s.cy, s.r);
    else if (!s.rot) {
      minX = Math.min(minX, s.cx - s.rx - pad);
      maxX = Math.max(maxX, s.cx + s.rx + pad);
      minY = Math.min(minY, s.cy - s.ry - pad);
      maxY = Math.max(maxY, s.cy + s.ry + pad);
    } else add(s.cx, s.cy, Math.max(s.rx, s.ry)); // 회전한 타원은 긴 반지름 원으로 덮는다
  }
  return { minX, minY, maxX, maxY };
}

// ── 시트 ────────────────────────────────────────────────

const PX_PER_HAND = -POKE_HAND.y / DEFAULT_CONFIG.handHeight;
const SHADOW_RX = +(DEFAULT_CONFIG.hurtHalfWidth * PX_PER_HAND).toFixed(1);
const SHADOW_RY = +(DEFAULT_CONFIG.hurtBottom * PX_PER_HAND).toFixed(1);

/** 프레임 사이 간격. 붙어 있으면 축소해 그릴 때 옆 프레임 픽셀이 번진다 */
const SPACING = 4;
const CELL_W = FIGURE_W + SPACING;
const CELL_H = FIGURE_H + SPACING;

export interface Frame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  svg: string;
}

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

function render(frames: Frame[], width: number, height: number): { svg: string; json: string } {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    frames.map((f) => `<g transform="translate(${f.x} ${f.y})">${f.svg}</g>`).join("") +
    `</svg>\n`;

  const json = {
    frames: Object.fromEntries(
      frames.map((f) => [
        f.name,
        {
          frame: { x: f.x, y: f.y, w: f.w, h: f.h },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: f.w, h: f.h },
          sourceSize: { w: f.w, h: f.h },
        },
      ]),
    ),
    meta: { image: "atlas.svg", size: { w: width, h: height }, scale: "1" },
  };
  return { svg, json: JSON.stringify(json, null, 2) + "\n" };
}
