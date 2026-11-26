// 편 가르기 아트 (SPEC Q22, docs/ART.md). 캐릭터 도형·포즈는 @hocade/shared/art 공용이고,
// 여기서는 편 3종의 프레임과 시트 배치만 만든다.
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

/**
 * 편 3종. 색**과** 포즈를 함께 달리해 색만으로 구분하지 않게 한다 (ARCHITECTURE §12 접근성).
 * 어려움(편 3개)에서만 세 번째가 쓰인다. 순서는 편 번호(0 왼쪽, 1 오른쪽, 2 아래)가 아니라
 * 프레임 이름 순서일 뿐이고, 어느 편이 어느 방향에 서는지는 씬이 라운드 시드로 정한다
 */
export const TEAM_STYLES: readonly { color: number; pose: Pose }[] = [
  { color: 0, pose: "idle" }, // red, 서기
  { color: 1, pose: "cheer" }, // blue, 만세
  { color: 2, pose: "poke" }, // yellow, 찌르기
];

export const teamFrame = (team: number) => `team${team}`;

/** 발밑 그림자 */
const SHADOW_H = 32;
const SHADOW_RX = 30;
const SHADOW_RY = 10;

export function buildAtlas(style: OutlineStyle = ATLAS_STYLE): { svg: string; json: string } {
  const { frames, width, height } = buildFrames(style);
  return render(frames, width, height);
}

export function buildFrames(style: OutlineStyle = ATLAS_STYLE): {
  frames: Frame[];
  width: number;
  height: number;
} {
  const cellW = FIGURE_W + SPACING;
  const frames: Frame[] = TEAM_STYLES.map((team, i) => {
    const f = figure(team.pose);
    const color = PLAYER_COLORS[team.color]!;
    return {
      name: teamFrame(i),
      x: i * cellW,
      y: 0,
      w: FIGURE_W,
      h: FIGURE_H,
      svg: sticker(f.shapes, color.fill, color.shade, highlight(f.head.cx, f.head.cy), style),
    };
  });
  frames.push({
    name: "shadow",
    x: TEAM_STYLES.length * cellW,
    y: 0,
    w: FIGURE_W,
    h: SHADOW_H,
    svg: `<ellipse cx="${FIGURE_W / 2}" cy="${SHADOW_H / 2}" rx="${SHADOW_RX}" ry="${SHADOW_RY}" fill="rgba(31,36,51,0.25)"/>`,
  });
  return {
    frames,
    width: (TEAM_STYLES.length + 1) * cellW,
    height: FIGURE_H,
  };
}

/** 외곽선까지 포함한 그림 범위 (프레임 밖으로 넘치면 옆 프레임에 번진다, art.test.ts) */
export function teamExtent(team: number) {
  return shapeExtent(figure(TEAM_STYLES[team]!.pose).shapes);
}
