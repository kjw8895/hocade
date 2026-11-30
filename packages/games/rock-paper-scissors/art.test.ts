/// <reference types="node" />
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildAtlas,
  HAND_COLORS,
  HAND_H,
  HAND_W,
  handExtent,
  handFrame,
  handShape,
  MONO_COLOR,
} from "./art";
import { HANDS } from "./rules";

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

describe("rock-paper-scissors 아틀라스", () => {
  it("커밋된 파일이 생성기 출력과 같다 (다르면 UPDATE_ATLAS=1로 다시 생성)", () => {
    expect(readFileSync(new URL("atlas.svg", dir), "utf8")).toBe(svg);
    expect(readFileSync(new URL("atlas.json", dir), "utf8")).toBe(json);
  });

  it("손 3종 × 색(보통)·같은 색(어려움)", () => {
    expect(Object.keys(atlas.frames)).toEqual([
      "hand0",
      "hand1",
      "hand2",
      "hand0-mono",
      "hand1-mono",
      "hand2-mono",
    ]);
    expect(handFrame(2, true)).toBe("hand2");
    expect(handFrame(2, false)).toBe("hand2-mono");
  });

  it("보통은 손마다 색이 다르고, 어려움 색은 그 셋과 겹치지 않는다", () => {
    expect(HAND_COLORS.length).toBe(HANDS);
    expect(new Set(HAND_COLORS).size).toBe(HANDS);
    expect(HAND_COLORS).not.toContain(MONO_COLOR);
  });

  it("손 모양이 서로 다르다 (어려움은 모양으로만 구분)", () => {
    const shapes = [0, 1, 2].map((h) => JSON.stringify(handShape(h).shapes));
    expect(new Set(shapes).size).toBe(HANDS);
  });

  it("손 그림이 외곽선까지 프레임 안에 있다 (옆 프레임에 번지지 않음)", () => {
    for (let hand = 0; hand < HANDS; hand++) {
      const e = handExtent(hand);
      expect({
        hand,
        inside: e.minX >= 0 && e.minY >= 0 && e.maxX <= HAND_W && e.maxY <= HAND_H,
      }).toEqual({ hand, inside: true });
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
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlap(rects[i]!, rects[j]!)).toBe(false);
      }
    }
  });
});
