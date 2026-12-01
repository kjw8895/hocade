// 결과 화면 캐릭터 (SPEC M10-31). 게임 씬과 같은 공용 캐릭터(@hocade/shared/art)를 웹 화면에 SVG로 그린다.
// 아틀라스 파일 없이 도형 함수를 그대로 써서, 캐릭터 모양이 바뀌면 결과 화면도 같이 바뀐다.
// 1등은 만세(cheer) 자세에 왕관, 나머지는 서기(idle). 왕관은 눈치 숫자 공개와 같은 금색 세 봉우리
import { PLAYER_COLORS } from "@hocade/shared";
import { ATLAS_STYLE, FIGURE_H, FIGURE_W, figure, highlight, sticker } from "@hocade/shared/art";

export type ResultPose = "idle" | "cheer";

/** 방에 없는 사람(나간 사람)의 색: 회색. 공유 이미지(shareCard rankingRows)와 같다 */
export const LEFT_COLOR_INDEX = PLAYER_COLORS.length - 1;

/** 왕관이 머리 위로 올라가는 높이 (viewBox 단위) */
const CROWN_TOP = 22;
const GOLD = { fill: "#ffc93c", edge: "#c7921b" } as const;

/** 왕관 (금색 세 봉우리 + 봉우리 끝 구슬). 만세 자세의 머리(중심 56, 46) 위에 얹는다 */
function crown(): string {
  const ball = (cx: number, cy: number) =>
    `<circle cx="${cx}" cy="${cy}" r="3.5" fill="${GOLD.fill}" stroke="${GOLD.edge}" stroke-width="2"/>`;
  return (
    `<g data-crown="">` +
    `<polygon points="38,24 34,0 47,11 56,-6 65,11 78,0 74,24" fill="${GOLD.fill}" stroke="${GOLD.edge}" stroke-width="3" stroke-linejoin="round"/>` +
    ball(34, -1) +
    ball(56, -7) +
    ball(78, -1) +
    `</g>`
  );
}

export interface FigureArt {
  /** <svg> 안에 넣을 도형들 */
  markup: string;
  viewBox: string;
  /** 너비 ÷ 높이 */
  aspect: number;
}

/**
 * 결과 화면 캐릭터 그림. colorIndex는 방 입장 순서(PLAYER_COLORS 번호)이고, 없거나 범위 밖이면 회색(나간 사람)
 */
export function figureArt(
  pose: ResultPose,
  colorIndex: number | undefined,
  withCrown = false,
): FigureArt {
  const color = PLAYER_COLORS[colorIndex ?? LEFT_COLOR_INDEX] ?? PLAYER_COLORS[LEFT_COLOR_INDEX]!;
  const f = figure(pose);
  const body = sticker(
    f.shapes,
    color.fill,
    color.shade,
    highlight(f.head.cx, f.head.cy),
    ATLAS_STYLE,
  );
  const top = withCrown ? -CROWN_TOP : 0;
  const height = FIGURE_H - top;
  return {
    markup: withCrown ? body + crown() : body,
    viewBox: `0 ${top} ${FIGURE_W} ${height}`,
    aspect: FIGURE_W / height,
  };
}
