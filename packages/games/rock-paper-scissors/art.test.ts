/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  BADGE,
  BADGE_EXTENT,
  buildAtlas,
  handFrame,
  handSize,
  type HandImage,
  RING_COLORS,
} from "./art";
import { HANDS } from "./rules";

const dir = new URL("./assets/", import.meta.url);

/** 손 PNG (0 가위, 1 바위, 2 보). 크기는 PNG 헤더(IHDR)의 너비·높이 */
const hands: HandImage[] = Array.from({ length: HANDS }, (_, hand) => {
  const png = readFileSync(new URL(`hand${hand}.png`, dir));
  return { base64: png.toString("base64"), w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
});
const { svg, json } = buildAtlas(hands);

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

describe("rock-paper-scissors 아틀라스", () => {
  it("커밋된 파일이 생성기 출력과 같다 (다르면 UPDATE_ATLAS=1로 다시 생성)", () => {
    expect(readFileSync(new URL("atlas.svg", dir), "utf8")).toBe(svg);
    expect(readFileSync(new URL("atlas.json", dir), "utf8")).toBe(json);
  });

  it("손 3종 × 테두리 색 배지(보통)·흰 원 배지(어려움)", () => {
    expect(Object.keys(atlas.frames)).toEqual([
      "hand0",
      "hand1",
      "hand2",
      "hand0-plain",
      "hand1-plain",
      "hand2-plain",
    ]);
    expect(handFrame(2, true)).toBe("hand2");
    expect(handFrame(2, false)).toBe("hand2-plain");
  });

  it("손 PNG는 시트에 한 번씩만 들어간다 (두 난이도가 함께 쓴다)", () => {
    for (const img of hands) expect(svg.split(img.base64).length - 1).toBe(1);
  });

  it("보통은 손마다 테두리 색이 다르다", () => {
    expect(RING_COLORS.length).toBe(HANDS);
    expect(new Set(RING_COLORS).size).toBe(HANDS);
  });

  it("손 그림 3장이 서로 다르다 (어려움은 모양으로만 구분)", () => {
    expect(new Set(hands.map((h) => h.base64)).size).toBe(HANDS);
  });

  it("원·그림자와 손 그림이 프레임 안에 있다 (옆 프레임에 번지지 않음)", () => {
    const e = BADGE_EXTENT;
    expect(e.minX >= 0 && e.minY >= 0 && e.maxX <= BADGE && e.maxY <= BADGE).toBe(true);
    for (const img of hands) {
      const s = handSize(img);
      expect(Math.max(s.w, s.h)).toBeLessThan(e.maxX - e.minX);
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
