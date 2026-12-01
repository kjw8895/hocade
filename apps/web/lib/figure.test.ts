// 결과 화면 캐릭터 SVG (SPEC M10-31)
import { PLAYER_COLORS } from "@hocade/shared";
import { FIGURE_H, FIGURE_W } from "@hocade/shared/art";
import { describe, expect, it } from "vitest";
import { figureArt, LEFT_COLOR_INDEX } from "./figure";

describe("figureArt", () => {
  it("플레이어 색으로 칠하고, 왕관이 없으면 캐릭터 프레임 그대로", () => {
    const art = figureArt("idle", 1);
    expect(art.markup).toContain(PLAYER_COLORS[1]!.fill);
    expect(art.markup).toContain(PLAYER_COLORS[1]!.shade);
    expect(art.markup).not.toContain("data-crown");
    expect(art.viewBox).toBe(`0 0 ${FIGURE_W} ${FIGURE_H}`);
    expect(art.aspect).toBeCloseTo(FIGURE_W / FIGURE_H);
  });

  it("왕관이면 머리 위로 viewBox를 늘리고 금색 왕관을 얹는다", () => {
    const art = figureArt("cheer", 0, true);
    expect(art.markup).toContain("data-crown");
    expect(art.markup).toContain("#ffc93c");
    expect(art.viewBox).toBe(`0 -22 ${FIGURE_W} ${FIGURE_H + 22}`);
  });

  it("서기와 만세는 모양이 다르다", () => {
    expect(figureArt("idle", 0).markup).not.toBe(figureArt("cheer", 0).markup);
  });

  it("색 번호가 없거나 범위 밖이면 회색(나간 사람)", () => {
    const gray = PLAYER_COLORS[LEFT_COLOR_INDEX]!.fill;
    expect(LEFT_COLOR_INDEX).toBe(11);
    expect(figureArt("idle", undefined).markup).toContain(gray);
    expect(figureArt("idle", 99).markup).toContain(gray);
  });
});
