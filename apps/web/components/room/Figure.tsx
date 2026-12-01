"use client";

import { useMemo } from "react";
import { figureArt, type ResultPose } from "../../lib/figure";

/**
 * 결과 화면 캐릭터 (SPEC M10-31). 공용 캐릭터 도형을 SVG로 그린다. 꾸밈 그림이라 화면 읽기에서는 숨긴다.
 * markup은 우리 순수 함수(lib/figure)가 만든 도형뿐이라 innerHTML로 넣는다 (사용자 입력이 섞이지 않는다)
 */
export function Figure({
  pose,
  colorIndex,
  crown = false,
  height,
}: {
  pose: ResultPose;
  /** 방 입장 순서(PLAYER_COLORS 번호). 없으면 회색(나간 사람) */
  colorIndex: number | undefined;
  crown?: boolean;
  /** 화면 높이(px). 너비는 그림 비율로 정한다 */
  height: number;
}) {
  const art = useMemo(() => figureArt(pose, colorIndex, crown), [pose, colorIndex, crown]);
  return (
    <svg
      aria-hidden
      className="block shrink-0"
      viewBox={art.viewBox}
      width={Math.round(height * art.aspect)}
      height={height}
      data-pose={pose}
      dangerouslySetInnerHTML={{ __html: art.markup }}
    />
  );
}
