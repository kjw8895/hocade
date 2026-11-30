// 편 가르기 아트 (SPEC Q22, docs/ART.md). 캐릭터 도형·포즈와 원 배지는 @hocade/shared/art 공용이고,
// 여기서는 편 4종의 배지 프레임과 시트 배치만 만든다.
// 캐릭터는 가위바위보 손 그림과 결을 맞춰 먹색 외곽선(ink)으로 칠하고, 편 색 테두리 원 배지에 담는다.
// 다시 만들기: UPDATE_ATLAS=1 pnpm --filter @hocade/games test
import { PLAYER_COLORS } from "@hocade/shared";
import {
  BADGE,
  BADGE_CIRCLE,
  badge,
  FIGURE_H,
  FIGURE_W,
  figure,
  highlight,
  render,
  shapeExtent,
  SPACING,
  sticker,
  type Frame,
  type Pose,
} from "@hocade/shared/art";

export { BADGE, BADGE_EXTENT } from "@hocade/shared/art";

/**
 * 편 4종. 색**과** 포즈를 함께 달리해 색만으로 구분하지 않게 한다 (ARCHITECTURE §12 접근성).
 * 보통은 이 중 2종, 어려움은 4종이 모두 쓰인다. 순서는 자리(방향·자리)가 아니라 프레임 이름 순서일 뿐이고,
 * 어느 편이 어느 자리에 서는지는 씬이 라운드 시드로 정한다
 */
export const TEAM_STYLES: readonly { color: number; pose: Pose }[] = [
  { color: 0, pose: "idle" }, // red, 서기
  { color: 1, pose: "cheer" }, // blue, 만세
  { color: 2, pose: "poke" }, // yellow, 찌르기
  { color: 3, pose: "stun" }, // green, 휘청 (어려움 편 4개, M5-21)
];

export const teamFrame = (team: number) => `team${team}`;

/** 캐릭터 프레임 높이 = 원 지름의 이 비율 */
const FIGURE_FIT = 0.86;
/** 캐릭터를 배지 안에 그리는 배율과 위치 (프레임 좌표 → 배지 좌표) */
const FIGURE_K = Math.round(((2 * BADGE_CIRCLE.r * FIGURE_FIT) / FIGURE_H) * 1000) / 1000;
const FIGURE_AT = {
  x: Math.round((BADGE_CIRCLE.cx - (FIGURE_W * FIGURE_K) / 2) * 10) / 10,
  y: Math.round((BADGE_CIRCLE.cy - (FIGURE_H * FIGURE_K) / 2 + 4) * 10) / 10,
};

export function buildAtlas(): { svg: string; json: string } {
  const { frames, width, height } = buildFrames();
  return render(frames, width, height);
}

export function buildFrames(): { frames: Frame[]; width: number; height: number } {
  const cell = BADGE + SPACING;
  const frames: Frame[] = TEAM_STYLES.map((team, i) => {
    const f = figure(team.pose);
    const color = PLAYER_COLORS[team.color]!;
    const body = sticker(f.shapes, color.fill, color.shade, highlight(f.head.cx, f.head.cy), "ink");
    return {
      name: teamFrame(i),
      x: i * cell,
      y: 0,
      w: BADGE,
      h: BADGE,
      svg: badge(
        `<g transform="translate(${FIGURE_AT.x} ${FIGURE_AT.y}) scale(${FIGURE_K})">${body}</g>`,
        color.fill,
      ),
    };
  });
  return { frames, width: TEAM_STYLES.length * cell, height: BADGE };
}

/** 캐릭터 그림이 배지 안에서 차지하는 범위 (외곽선 포함, 배지 좌표) — 흰 원 안에 들어가야 한다 */
export function teamExtent(team: number) {
  const e = shapeExtent(figure(TEAM_STYLES[team]!.pose).shapes);
  const at = (x: number, y: number) => ({
    x: FIGURE_AT.x + x * FIGURE_K,
    y: FIGURE_AT.y + y * FIGURE_K,
  });
  const min = at(e.minX, e.minY);
  const max = at(e.maxX, e.maxY);
  return { minX: min.x, minY: min.y, maxX: max.x, maxY: max.y };
}
