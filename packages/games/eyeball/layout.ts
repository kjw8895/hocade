// 눈대중 화면 배치 (디자인 해상도 720×1280). 씬이 그리고, E2E·소개 그림이 같은 값으로 누를 자리를 계산한다. Phaser를 쓰지 않는다
import { SIZE, type EyeballBoard } from "./rules";

export const W = 720;
export const H = 1280;
/** 문제 판: 흰 정사각형 */
export const PANEL = { x: 40, y: 290, size: 640 };
export const SCALE = PANEL.size / SIZE;
export const BUTTON = { x: W / 2, y: 1030, w: 420, h: 116 };
/** 도착 지점: 바닥 선 높이 (화면 y)와 양 끝 여백을 뺀 판 폭을 그대로 0~1000으로 쓴다 */
export const GROUND_Y = PANEL.y + 500;
/** 각도: 막대 중심과 길이 */
export const ANGLE = { x: W / 2, y: PANEL.y + PANEL.size / 2, arm: 260, arc: 90 };
/** 비율: 선 높이와 판 안쪽 여백 */
export const RATIO = { y: PANEL.y + 320, pad: 40 };

/** 바닥 위치(0~1000) → 화면 x */
export const groundX = (v: number) => PANEL.x + v * SCALE;

/** 비율 선의 왼쪽 끝과 길이 (화면 px). 길이가 달라도 늘 화면 가운데에 놓는다 */
export function ratioLine(r: EyeballBoard["ratio"]) {
  const scale = (PANEL.size - RATIO.pad * 2) / SIZE;
  return { left: (W - r.len * scale) / 2, width: r.len * scale };
}

/** 값(0.1°, 왼쪽에서 dir 쪽으로) → 그리기용 라디안 (3시 방향에서 화면 시계 방향) */
export const angleRad = (v: number, dir: "cw" | "ccw") =>
  Math.PI + ((dir === "cw" ? v : -v) * Math.PI) / 1_800;
