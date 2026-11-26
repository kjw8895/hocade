/// <reference types="node" />
import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildAtlas, FIGURE_H, FIGURE_W, TEAM_STYLES, teamExtent, teamFrame } from "./art";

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

describe("left-right 아틀라스", () => {
  it("커밋된 파일이 생성기 출력과 같다 (다르면 UPDATE_ATLAS=1로 다시 생성)", () => {
    expect(readFileSync(new URL("atlas.svg", dir), "utf8")).toBe(svg);
    expect(readFileSync(new URL("atlas.json", dir), "utf8")).toBe(json);
  });

  it("편 3종 + 그림자", () => {
    expect(Object.keys(atlas.frames)).toEqual(["team0", "team1", "team2", "shadow"]);
  });

  it("편마다 색과 포즈가 모두 다르다 (색만으로 구분하지 않기)", () => {
    expect(new Set(TEAM_STYLES.map((t) => t.color)).size).toBe(TEAM_STYLES.length);
    expect(new Set(TEAM_STYLES.map((t) => t.pose)).size).toBe(TEAM_STYLES.length);
    // 어려움이 편 3개이므로 3종은 있어야 한다 (rules.ts CONFIGS.hard.teams)
    expect(TEAM_STYLES.length).toBeGreaterThanOrEqual(3);
    expect(teamFrame(2)).toBe("team2");
  });

  it("편 그림이 외곽선까지 프레임 안에 있다 (옆 프레임에 번지지 않음)", () => {
    TEAM_STYLES.forEach((_, team) => {
      const e = teamExtent(team);
      expect({
        team,
        inside: e.minX >= 0 && e.minY >= 0 && e.maxX <= FIGURE_W && e.maxY <= FIGURE_H,
      }).toEqual({ team, inside: true });
    });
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
