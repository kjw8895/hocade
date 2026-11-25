/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { PLAYER_COLORS } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { buildAtlas } from "./art";

const dir = new URL("./assets/", import.meta.url);
const { svg, json } = buildAtlas();

if (process.env.UPDATE_ATLAS === "1") {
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

describe("poke-out 아틀라스", () => {
  it("커밋된 파일이 생성기 출력과 같다 (다르면 UPDATE_ATLAS=1로 다시 생성)", () => {
    expect(readFileSync(new URL("atlas.svg", dir), "utf8")).toBe(svg);
    expect(readFileSync(new URL("atlas.json", dir), "utf8")).toBe(json);
  });

  it("캐릭터 12색 + 허수아비·그림자·스턴·여의봉 프레임", () => {
    expect(Object.keys(atlas.frames)).toEqual([
      ...PLAYER_COLORS.map((_, i) => `body-${i}`),
      "dummy",
      "shadow",
      "stun",
      "staff",
    ]);
  });

  it("모든 프레임이 시트 안에 있고 서로 겹치지 않는다", () => {
    const rects = Object.values(atlas.frames).map((f) => f.frame);
    const { w, h } = atlas.meta.size;
    for (const r of rects) {
      expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= w && r.y + r.h <= h).toBe(true);
    }
    const overlap = (a: Rect, b: Rect) =>
      a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlap(rects[i]!, rects[j]!)).toBe(false);
      }
    }
  });
});
