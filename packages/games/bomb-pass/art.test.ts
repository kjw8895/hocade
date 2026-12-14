/// <reference types="node" />
// M5-104: 폭탄 돌리기 아트라스 (미로탈출과 같은 캐릭터) — 커밋된 파일 = 생성기 출력, 12색 × 포즈 5종, 프레임이 서로 겹치지 않는다
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PLAYER_COLORS } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { buildAtlas, FIGURE_H, FIGURE_W, figureExtent, frameName, POSES } from "./art";

const dir = new URL("./assets/", import.meta.url);
const { svg, json } = buildAtlas();

if (process.env.UPDATE_ATLAS === "1") {
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL("atlas.svg", dir), svg);
  writeFileSync(new URL("atlas.json", dir), json);
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
const atlas = JSON.parse(json) as {
  frames: Record<string, { frame: Rect }>;
  meta: { size: { w: number; h: number } };
};

describe("bomb-pass 아틀라스", () => {
  it("커밋된 파일이 생성기 출력과 같다 (다르면 UPDATE_ATLAS=1로 다시 생성)", () => {
    expect(readFileSync(new URL("atlas.svg", dir), "utf8")).toBe(svg);
    expect(readFileSync(new URL("atlas.json", dir), "utf8")).toBe(json);
  });

  it("캐릭터 12색 × 포즈 5종 (서기·걷기·만세·휘청·주저앉기)", () => {
    expect(Object.keys(atlas.frames)).toEqual(
      PLAYER_COLORS.flatMap((_, c) => POSES.map((pose) => frameName(c, pose))),
    );
  });

  it("그림이 외곽선까지 프레임 안에 있다 (옆 프레임에 번지지 않음)", () => {
    for (const pose of POSES) {
      const e = figureExtent(pose);
      expect({
        pose,
        inside: e.minX >= 0 && e.minY >= 0 && e.maxX <= FIGURE_W && e.maxY <= FIGURE_H,
      }).toEqual({ pose, inside: true });
    }
  });

  it("모든 프레임이 시트 안에 있고 서로 2px 이상 떨어져 있다", () => {
    const rects = Object.values(atlas.frames).map((f) => f.frame);
    const { w, h } = atlas.meta.size;
    for (const r of rects) {
      expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h).toBe(true);
    }
    const overlap = (a: Rect, b: Rect) =>
      a.x < b.x + b.w + 2 && b.x < a.x + a.w + 2 && a.y < b.y + b.h + 2 && b.y < a.y + a.h + 2;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) expect(overlap(rects[i]!, rects[j]!)).toBe(false);
    }
  });
});
