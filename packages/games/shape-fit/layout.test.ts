import { createRng } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { key } from "./grid";
import { boardLayout, H, PAD, placedPivot, slotCenter, slotRect, snap, W } from "./layout";
import { CONFIGS, fits, pieceCells, rules } from "./rules";

const boards = Array.from({ length: 20 }, (_, i) =>
  rules.board(createRng(i + 1), i % 2 ? CONFIGS.hard : CONFIGS.normal),
);

describe("도형 맞추기 배치", () => {
  it("판은 보관함 위에서 화면 안에 들어간다", () => {
    for (const b of boards) {
      const L = boardLayout(b);
      b.answer.forEach((pl, p) => {
        const pv = placedPivot(b, L, p, pl);
        expect(pv.x).toBeGreaterThan(0);
        expect(pv.x).toBeLessThan(W);
        expect(pv.y).toBeGreaterThan(PAD.top);
        expect(pv.y).toBeLessThan(L.tray.top - PAD.gap);
      });
      expect(L.tray.bottom).toBeLessThanOrEqual(H);
    }
  });

  it("보관함 칸은 조각마다 다르고 보관함 상자 안에 있다", () => {
    for (const b of boards) {
      const L = boardLayout(b);
      const count = b.pieces.length;
      const centers = new Set<string>();
      for (let i = 0; i < count; i++) {
        const r = slotRect(L, i, count);
        expect(r.y).toBeGreaterThanOrEqual(L.tray.top);
        expect(r.y + r.h).toBeLessThanOrEqual(L.tray.bottom + 0.001);
        expect(r.x).toBeGreaterThanOrEqual(L.tray.left);
        expect(r.x + r.w).toBeLessThanOrEqual(L.tray.right + 0.001);
        centers.add(JSON.stringify(slotCenter(L, i, count)));
      }
      expect(centers.size).toBe(count);
    }
  });

  it("정답 기준점에 놓으면 정답 자리에 붙고, 멀리 놓으면 붙지 않는다", () => {
    for (const b of boards) {
      const L = boardLayout(b);
      const play = rules.start(b);
      b.answer.forEach((pl, p) => {
        expect(snap(b, play, L, p, pl[0], placedPivot(b, L, p, pl))).toEqual(pl);
        expect(snap(b, play, L, p, pl[0], { x: 8, y: 8 })).toBeNull();
      });
    }
  });

  it("붙는 자리는 늘 놓을 수 있는 자리다: 이미 놓인 조각과 겹치지 않는다", () => {
    for (const b of boards) {
      const L = boardLayout(b);
      // 조각 0을 정답 자리에 둔 뒤, 다른 조각을 조각 0의 기준점에 놓아 본다
      const play = rules.move(
        b,
        rules.start(b),
        { p: 0, r: b.answer[0]![0], x: b.answer[0]![1], y: b.answer[0]![2] },
        0,
      );
      const taken = new Set(pieceCells(b, 0, b.answer[0]!).map(key));
      const at = placedPivot(b, L, 0, b.answer[0]!);
      for (let p = 1; p < b.pieces.length; p++) {
        for (let r = 0; r < 6; r++) {
          const pl = snap(b, play, L, p, r % (b.grid === "tri" ? 6 : 4), at);
          if (pl === null) continue;
          expect(fits(b, play, p, pl)).toBe(true);
          expect(pieceCells(b, p, pl).some((c) => taken.has(key(c)))).toBe(false);
        }
      }
    }
  });
});
