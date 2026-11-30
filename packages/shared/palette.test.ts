import { describe, expect, it } from "vitest";
import { contrastRatio, SCENE_UI } from "./palette";

describe("contrastRatio", () => {
  it("흰색↔검정이 최대(21), 같은 색은 1", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 1);
    expect(contrastRatio(0x3f4860, 0x3f4860)).toBe(1);
  });

  it('0xRRGGBB와 "#rrggbb"를 같은 색으로 본다', () => {
    expect(contrastRatio(0xe8e2d2, "#3f4860")).toBeCloseTo(contrastRatio("#e8e2d2", 0x3f4860), 5);
  });
});

// M5-22: 입력 UI가 바탕에 묻히지 않게 하는 규칙. 새 무대 배경·버튼 색을 SCENE_UI에 더하면
// 여기서 자동으로 검사된다 (10초세기에서 멈춤 버튼이 안 보였던 문제)
describe("SCENE_UI 대비", () => {
  it("버튼 위 글자는 버튼 바탕과 4.5:1 이상", () => {
    expect(contrastRatio(SCENE_UI.text.on, SCENE_UI.button.panel)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(SCENE_UI.text.on, SCENE_UI.button.panelDown)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(SCENE_UI.text.on, SCENE_UI.button.panelDim)).toBeGreaterThanOrEqual(4.5);
  });

  it("못 누르는 버튼의 흐린 글자도 그 버튼 바탕과 3:1 이상", () => {
    expect(contrastRatio(SCENE_UI.text.dim, SCENE_UI.button.panelDim)).toBeGreaterThanOrEqual(3);
  });

  it("밝은 무대 위 버튼은 바탕과 3:1 이상", () => {
    for (const [name, color] of Object.entries(SCENE_UI.button)) {
      expect(contrastRatio(color, SCENE_UI.bg.light), `${name} on bg.light`).toBeGreaterThanOrEqual(
        3,
      );
    }
  });

  it("버튼은 불투명이어야 한다: 반투명 흰 버튼은 밝은 무대에서 글자가 묻힌다", () => {
    // 고치기 전 터치 A 버튼(흰색 25%)을 밝은 무대 위에 올린 색
    const blended = 0xeee9dd;
    expect(contrastRatio(SCENE_UI.text.on, blended)).toBeLessThan(1.5);
    // 같은 글자를 불투명 버튼 위에 올리면 또렷하다
    expect(contrastRatio(SCENE_UI.text.on, SCENE_UI.button.panel)).toBeGreaterThan(8);
  });
  // M5-25: 화면에 겹치는 조작부는 무대 밝기에 맞춰 고른다 (manifest.stage → SCENE_UI.overlay)
  it("조작부 글자는 그 버튼면과 4.5:1 이상", () => {
    for (const [stage, skin] of Object.entries(SCENE_UI.overlay)) {
      expect(contrastRatio(skin.on, skin.pad), `overlay.${stage} 글자`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("조이스틱 홈은 버튼면과 구분된다 (1.2:1 이상)", () => {
    for (const [stage, skin] of Object.entries(SCENE_UI.overlay)) {
      expect(contrastRatio(skin.well, skin.pad), `overlay.${stage} 홈`).toBeGreaterThanOrEqual(1.2);
    }
  });

  it("조작부는 제 무대에 녹아든다: 버튼면과 무대의 밝기 차가 크지 않다 (6:1 미만)", () => {
    // 어두운 조작부를 크림 무대에 올리면 구멍처럼 뚫려 보인다 (2026-11-28 플레이 피드백).
    // 형태는 그림자가 만들고, 색은 무대 쪽에 붙인다
    expect(contrastRatio(SCENE_UI.overlay.light.pad, SCENE_UI.bg.light)).toBeLessThan(6);
    expect(contrastRatio(SCENE_UI.overlay.dark.pad, SCENE_UI.bg.dark)).toBeLessThan(6);
  });
});
