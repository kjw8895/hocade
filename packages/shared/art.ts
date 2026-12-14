// 캐릭터 그림 (docs/ART.md). 게임마다 쓰는 포즈가 달라도 캐릭터는 하나라 여기 모아 둔다
// (게임 폴더끼리는 import하지 않는다). 아틀라스 파일은 게임별 art.ts가 만든다.
//
// 여기 있는 것은 SVG **문자열**만 만드는 순수 함수다 — DOM·Phaser를 쓰지 않는다.
// 캐릭터는 "둥근 큰 머리, 얼굴 없음, 짧고 뭉툭한 팔다리"의 서 있는 사람 모양에 흰 스티커 테두리 (SPEC Q26).
// 기본 방향은 오른쪽이고, 왼쪽을 보면 씬이 좌우로 뒤집는다.
import { STICKER } from "./palette";

/** 캐릭터 프레임 크기 */
export const FIGURE_W = 112;
export const FIGURE_H = 148;
/** 발 위치 = 월드 좌표의 캐릭터 중심. 씬은 스프라이트 origin을 여기에 맞춘다 */
const FOOT_Y = 134;
export const FIGURE_ORIGIN = { x: 0.5, y: FOOT_Y / FIGURE_H } as const;

/** 캐릭터 포즈 전부. 게임은 쓰는 것만 아틀라스에 넣는다 (예: 인내의 계단은 poke·stun 없음) */
export const POSES = ["idle", "walk", "poke", "stun", "cheer", "jump", "slump"] as const;
export type Pose = (typeof POSES)[number];

// ── 도형 ────────────────────────────────────────────────

export type Shape =
  | { t: "circle"; cx: number; cy: number; r: number }
  | { t: "ellipse"; cx: number; cy: number; rx: number; ry: number; rot?: number }
  | { t: "limb"; x1: number; y1: number; x2: number; y2: number; w: number };

const OUTLINE = 12; // 외곽선 두께 (양쪽 합)
const RIM = 6; // 흰 테두리 두께 (양쪽 합)
const INK = 9; // ink 방식 외곽선 두께 (양쪽 합). 흰 테두리가 없어 OUTLINE + RIM 안에 들어간다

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
/**
 * 테두리 방식: dark=흰 테두리+검은 외곽선, tone=흰 테두리+같은 계열 진한 외곽선, rim=흰 테두리만,
 * ink=흰 테두리 없이 먹색 외곽선만(원 배지 안 캐릭터, 가위바위보 손 그림 결), none=없음
 */
export type OutlineStyle = "dark" | "tone" | "rim" | "ink" | "none";

/** 캐릭터는 흰 스티커 테두리를 두른다 (SPEC Q26, 2026-11-27 변경). 다른 방식은 비교용 */
export const ATLAS_STYLE: OutlineStyle = "rim";

/** #rrggbb를 검정 쪽으로 k(0~1)만큼 섞는다 */
function darken(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) =>
    Math.round(v * (1 - k))
      .toString(16)
      .padStart(2, "0");
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

export function sticker(
  shapes: Shape[],
  fill: string,
  shade: string,
  extra = "",
  style: OutlineStyle = "dark",
): string {
  if (style === "ink") {
    return (
      layer(shapes, STICKER.ink, INK) +
      layer(shapes, shade, 0) +
      layer(shapes, fill, -4, -1.5, -2) +
      extra
    );
  }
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

/** 머리 왼쪽 위 흰 하이라이트 하나 (docs/ART.md §1) */
export const highlight = (cx: number, cy: number) =>
  `<ellipse cx="${cx - 8}" cy="${cy - 10}" rx="8" ry="5" fill="#ffffff" opacity="0.6" transform="rotate(-30 ${cx - 8} ${cy - 10})"/>`;

export interface Figure {
  shapes: Shape[];
  head: { cx: number; cy: number };
}

/** 포즈별 몸 모양. 뒤쪽 팔·다리 → 몸통 → 앞쪽 팔·다리 → 머리 순서로 쌓는다 */
export function figure(pose: Pose): Figure {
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
      // 몸을 오른쪽으로 숙이고 두 팔을 앞으로 쭉 뻗는다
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
    case "jump":
      // 점프: 무릎을 접어 발을 끌어올리고 두 팔을 위로 (인내의 계단, M5-31)
      return {
        shapes: [
          limb(50, 104, 40, 116, 16),
          foot(38, 120),
          torso(57, -4),
          limb(64, 104, 74, 114, 16),
          foot(78, 117),
          limb(40, 72, 30, 50),
          limb(73, 72, 86, 52),
          head(58, 42),
        ],
        head: { cx: 58, cy: 42 },
      };
    case "slump":
      // 주저앉기: 엉덩이를 바닥에 대고 두 다리를 앞으로 뻗고, 팔은 축 늘어뜨리고, 머리는 앞으로 숙인다
      // (폭탄 돌리기에서 터진 사람, M5-106)
      return {
        shapes: [
          limb(40, 96, 28, 120),
          limb(54, 114, 86, 116, 16),
          foot(91, 113),
          { t: "ellipse", cx: 46, cy: 102, rx: 21, ry: 24, rot: 12 },
          limb(50, 122, 84, 128, 16),
          foot(89, 126),
          limb(60, 94, 70, 114),
          head(60, 70),
        ],
        head: { cx: 60, cy: 70 },
      };
  }
}

/** 외곽선까지 포함한 그림 범위. 프레임 밖으로 넘치면 옆 프레임에 번진다 (게임별 art.test.ts) */
export function shapeExtent(shapes: readonly Shape[]) {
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
  for (const s of shapes) {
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

// ── 원 배지 ─────────────────────────────────────────────
// 줄에 서는 그림(가위바위보 손, 편 가르기 캐릭터)을 담는 흰 원. 두 게임이 같은 모양·크기를 쓴다 (docs/ART.md)

/** 배지 프레임 크기 (정사각형) */
export const BADGE = 240;
/** 원: 그림자가 아래로 비어져 나오도록 가운데보다 조금 위에 둔다 */
export const BADGE_CIRCLE = { cx: BADGE / 2, cy: BADGE / 2 - 6, r: 108 } as const;
const BADGE_SHADOW_DY = 7;
/** 색 테두리 두께 */
export const BADGE_RING_W = 12;

/** 그림자 → (색 테두리) → 흰 원 → 안에 그릴 것. ring이 null이면 테두리 없는 흰 원 */
export function badge(inner: string, ring: string | null): string {
  const { cx, cy, r } = BADGE_CIRCLE;
  return (
    `<circle cx="${cx}" cy="${cy + BADGE_SHADOW_DY}" r="${r}" fill="rgba(31,36,51,0.18)"/>` +
    (ring
      ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${ring}"/><circle cx="${cx}" cy="${cy}" r="${r - BADGE_RING_W}" fill="#ffffff"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff"/>`) +
    inner
  );
}

/** 원·그림자가 차지하는 범위 (게임별 art.test.ts가 프레임 안인지 확인) */
export const BADGE_EXTENT = {
  minX: BADGE_CIRCLE.cx - BADGE_CIRCLE.r,
  maxX: BADGE_CIRCLE.cx + BADGE_CIRCLE.r,
  minY: BADGE_CIRCLE.cy - BADGE_CIRCLE.r,
  maxY: BADGE_CIRCLE.cy + BADGE_SHADOW_DY + BADGE_CIRCLE.r,
} as const;

// ── 시트 ────────────────────────────────────────────────

/** 프레임 사이 간격. 붙어 있으면 축소해 그릴 때 옆 프레임 픽셀이 번진다 */
export const SPACING = 4;

export interface Frame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  svg: string;
}

/** 프레임 목록 → SVG 시트 1장 + Phaser 아틀라스 JSON(hash) */
export function render(
  frames: Frame[],
  width: number,
  height: number,
): { svg: string; json: string } {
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
