// 가위바위보 아트 (SPEC Q61, docs/ART.md). 손 그림은 사용자가 직접 그린 PNG(assets/hand{0~2}.png)이고,
// 여기서는 손을 담는 원 배지(흰 원·테두리 색·그림자)와 시트 배치를 만든다.
// 손 PNG는 시트 SVG 안에 data URI로 한 번씩 넣고 보통·어려움 프레임이 함께 쓴다 (씬은 atlas.svg 하나만 불러온다).
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS } from "@hocade/shared";
import { render, SPACING, type Frame } from "@hocade/shared/art";

/** 배지 프레임 크기 (정사각형) */
export const BADGE = 240;

/** 원: 그림자가 아래로 비어져 나오도록 가운데보다 조금 위에 둔다 */
const CIRCLE = { cx: BADGE / 2, cy: BADGE / 2 - 6, r: 108 };
const SHADOW_DY = 7;
const RING_W = 12;
/** 손 그림의 긴 변 = 원 지름의 이 비율 */
const HAND_FIT = 0.66;

/**
 * 손 번호(0 가위, 1 바위, 2 보) → 보통 난이도 원 테두리 색 (PLAYER_COLORS 번호).
 * 어려움은 테두리 없는 흰 원이라 손 모양으로만 구분한다 (docs/GAMES.md). 값은 임시값 (SPEC Q61)
 */
export const RING_COLORS: readonly number[] = [0, 1, 2]; // red, blue, yellow

export const handFrame = (hand: number, colored: boolean) =>
  colored ? `hand${hand}` : `hand${hand}-plain`;

/** 손 PNG 한 장 (base64와 픽셀 크기). 파일 읽기는 node 쪽(art.test.ts)에서 한다 */
export interface HandImage {
  base64: string;
  w: number;
  h: number;
}

/** 원 안에 그릴 손 크기 */
export function handSize(img: HandImage): { w: number; h: number } {
  const k = (2 * CIRCLE.r * HAND_FIT) / Math.max(img.w, img.h);
  return { w: Math.round(img.w * k), h: Math.round(img.h * k) };
}

export function buildAtlas(hands: readonly HandImage[]): { svg: string; json: string } {
  const { frames, width, height } = buildFrames(hands);
  return render(frames, width, height);
}

/** 위 줄에 테두리 색 배지 3개(보통), 아래 줄에 흰 원 배지 3개(어려움) */
export function buildFrames(hands: readonly HandImage[]): {
  frames: Frame[];
  width: number;
  height: number;
} {
  const cell = BADGE + SPACING;
  const defs =
    "<defs>" +
    hands
      .map((img, hand) => {
        const s = handSize(img);
        return `<image id="rps-hand${hand}" width="${s.w}" height="${s.h}" href="data:image/png;base64,${img.base64}"/>`;
      })
      .join("") +
    "</defs>";

  const frames: Frame[] = [];
  for (const colored of [true, false]) {
    hands.forEach((img, hand) => {
      const s = handSize(img);
      const { cx, cy, r } = CIRCLE;
      const ring = colored ? PLAYER_COLORS[RING_COLORS[hand]!]!.fill : null;
      const svg =
        (frames.length === 0 ? defs : "") +
        `<circle cx="${cx}" cy="${cy + SHADOW_DY}" r="${r}" fill="rgba(31,36,51,0.18)"/>` +
        (ring
          ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${ring}"/><circle cx="${cx}" cy="${cy}" r="${r - RING_W}" fill="#ffffff"/>`
          : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffffff"/>`) +
        `<use href="#rps-hand${hand}" x="${cx - s.w / 2}" y="${cy - s.h / 2}"/>`;
      frames.push({
        name: handFrame(hand, colored),
        x: hand * cell,
        y: colored ? 0 : cell,
        w: BADGE,
        h: BADGE,
        svg,
      });
    });
  }
  return { frames, width: hands.length * cell, height: 2 * cell };
}

/** 원·그림자가 프레임 안에 들어가는가 (art.test.ts) */
export const badgeExtent = {
  minX: CIRCLE.cx - CIRCLE.r,
  maxX: CIRCLE.cx + CIRCLE.r,
  minY: CIRCLE.cy - CIRCLE.r,
  maxY: CIRCLE.cy + SHADOW_DY + CIRCLE.r,
};
