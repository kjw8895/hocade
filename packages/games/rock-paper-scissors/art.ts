// 가위바위보 아트 (SPEC Q22·Q61, docs/ART.md). 손 그림은 공용 캐릭터에 없어 여기서 도형으로 만든다.
// 칠하기(흰 스티커 테두리·음영)와 시트 배치는 @hocade/shared/art 공용을 쓴다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS } from "@hocade/shared";
import {
  ATLAS_STYLE,
  highlight,
  render,
  shapeExtent,
  SPACING,
  sticker,
  type Frame,
  type OutlineStyle,
  type Shape,
} from "@hocade/shared/art";

/** 손 프레임 크기. 손목이 아래, 손끝이 위다 */
export const HAND_W = 140;
export const HAND_H = 150;

/**
 * 손 번호(0 가위, 1 바위, 2 보) → 보통 난이도 색 (PLAYER_COLORS 번호).
 * 어려움은 세 손이 모두 MONO_COLOR라 모양으로만 구분한다 (docs/GAMES.md). 값은 임시값 (SPEC Q61)
 */
export const HAND_COLORS: readonly number[] = [0, 1, 2]; // red, blue, yellow
export const MONO_COLOR = 11; // gray

export const handFrame = (hand: number, colored: boolean) =>
  colored ? `hand${hand}` : `hand${hand}-mono`;

const limb = (x1: number, y1: number, x2: number, y2: number, w: number): Shape => ({
  t: "limb",
  x1,
  y1,
  x2,
  y2,
  w,
});

/** 손목 (세 손 공통) */
const WRIST = limb(70, 110, 70, 124, 32);

/**
 * 손 모양. 실루엣이 크게 다르게(두 손가락 V·주먹·펼친 다섯 손가락) 해서 색 없이도 구분된다.
 * 손목 → 손가락 → 손바닥 → 엄지 순서로 쌓는다
 */
export function handShape(hand: number): { shapes: Shape[]; palm: { cx: number; cy: number } } {
  if (hand === 0) {
    // 가위: 검지·중지를 V로 펴고, 약지·새끼는 접는다
    const palm = { cx: 70, cy: 90 };
    return {
      palm,
      shapes: [
        WRIST,
        limb(60, 74, 42, 24, 18),
        limb(80, 74, 98, 26, 18),
        { t: "ellipse", ...palm, rx: 32, ry: 26 },
        { t: "circle", cx: 92, cy: 72, r: 11 },
        limb(44, 98, 70, 86, 17),
      ],
    };
  }
  if (hand === 1) {
    // 바위: 주먹. 손가락 마디 네 개가 위에 나란히, 엄지가 앞을 가로지른다
    const palm = { cx: 70, cy: 84 };
    return {
      palm,
      shapes: [
        WRIST,
        { t: "ellipse", ...palm, rx: 36, ry: 30 },
        { t: "circle", cx: 44, cy: 58, r: 12 },
        { t: "circle", cx: 61, cy: 54, r: 12 },
        { t: "circle", cx: 79, cy: 54, r: 12 },
        { t: "circle", cx: 96, cy: 58, r: 12 },
        limb(42, 88, 76, 76, 18),
      ],
    };
  }
  // 보: 다섯 손가락을 모두 편다
  const palm = { cx: 70, cy: 92 };
  return {
    palm,
    shapes: [
      WRIST,
      limb(50, 78, 36, 34, 15),
      limb(62, 74, 56, 22, 15),
      limb(78, 74, 82, 22, 15),
      limb(90, 78, 102, 32, 15),
      { t: "ellipse", ...palm, rx: 34, ry: 28 },
      limb(44, 98, 20, 72, 16),
    ],
  };
}

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const { frames, width, height } = buildFrames(style);
  return render(frames, width, height);
}

/** 한 줄에 색 손 3개, 아래 줄에 같은 색 손 3개 */
export function buildFrames(style: OutlineStyle = ATLAS_STYLE): {
  frames: Frame[];
  width: number;
  height: number;
} {
  const cellW = HAND_W + SPACING;
  const cellH = HAND_H + SPACING;
  const frames: Frame[] = [];
  for (const colored of [true, false]) {
    for (let hand = 0; hand < HAND_COLORS.length; hand++) {
      const { shapes, palm } = handShape(hand);
      const color = PLAYER_COLORS[colored ? HAND_COLORS[hand]! : MONO_COLOR]!;
      frames.push({
        name: handFrame(hand, colored),
        x: hand * cellW,
        y: colored ? 0 : cellH,
        w: HAND_W,
        h: HAND_H,
        svg: sticker(shapes, color.fill, color.shade, highlight(palm.cx, palm.cy), style),
      });
    }
  }
  return { frames, width: HAND_COLORS.length * cellW, height: 2 * cellH };
}

/** 외곽선까지 포함한 그림 범위 (프레임 밖으로 넘치면 옆 프레임에 번진다, art.test.ts) */
export function handExtent(hand: number) {
  return shapeExtent(handShape(hand).shapes);
}
