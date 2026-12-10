import { describe, expect, it } from "vitest";
import {
  canonicalKey,
  type Cell,
  type Grid,
  isBar,
  isUp,
  key,
  normalize,
  place,
  shapeKey,
  square,
  tri,
  turn,
} from "./grid";

const has = (cells: readonly Cell[], c: Cell) => cells.some((d) => d[0] === c[0] && d[1] === c[1]);

describe.each([
  ["사각형", square, 4, 3],
  ["삼각형", tri, 6, 3],
] as const)("%s 칸", (_name, g: Grid, rotations, size) => {
  const frame = g.frame(size);

  it(`한 바퀴는 ${rotations}번이고, 그만큼 돌리면 제자리`, () => {
    expect(g.rotations).toBe(rotations);
    for (const c of frame) {
      let d: Cell = c;
      for (let i = 0; i < rotations; i++) d = g.rotate(d);
      expect(d).toEqual(c);
    }
  });

  it("이웃은 서로 이웃이고, 돌려도 이웃 관계가 그대로", () => {
    for (const c of frame) {
      for (const n of g.neighbors(c)) {
        expect(has(g.neighbors(n), c)).toBe(true);
        expect(has(g.neighbors(g.rotate(n)), g.rotate(c))).toBe(true);
      }
    }
  });

  it("평행 이동 뒤 원점으로 옮기면 같은 모양", () => {
    const shape = frame.slice(0, 4);
    expect(
      normalize(
        g,
        shape.map((c) => g.shift(c, 5, -3)),
      ),
    ).toEqual(normalize(g, shape));
  });

  it("돌린 모양은 canonicalKey가 같고, place는 돌린 뒤 옮긴다", () => {
    const shape = normalize(g, frame.slice(0, 5));
    for (let k = 0; k < rotations; k++) {
      expect(canonicalKey(g, turn(g, shape, k))).toBe(canonicalKey(g, shape));
      expect(shapeKey(g, place(g, shape, k, 2, 1))).toBe(shapeKey(g, turn(g, shape, k)));
    }
  });

  it("칸 열쇠는 칸마다 다르다", () => {
    expect(new Set(frame.map(key)).size).toBe(frame.length);
  });
});

describe("사각형 칸", () => {
  it("틀 3×3은 9칸, 이웃 4개", () => {
    expect(square.frame(3)).toHaveLength(9);
    expect(square.neighbors([1, 1])).toEqual([
      [1, 0],
      [2, 1],
      [1, 2],
      [0, 1],
    ]);
  });

  it("시계 방향 90도: 오른쪽 → 아래", () => {
    expect(square.rotate([1, 0])).toEqual([0, 1]);
    expect(
      turn(
        square,
        [
          [0, 0],
          [1, 0],
          [2, 0],
        ],
        1,
      ),
    ).toEqual([
      [0, 0],
      [0, 1],
      [0, 2],
    ]);
  });

  it("막대: 한 열이나 한 줄", () => {
    expect(
      isBar(square, [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0],
      ]),
    ).toBe(true);
    expect(
      isBar(square, [
        [2, 0],
        [2, 1],
        [2, 2],
      ]),
    ).toBe(true);
    expect(
      isBar(square, [
        [0, 0],
        [1, 0],
        [1, 1],
      ]),
    ).toBe(false);
  });
});

describe("삼각형 칸", () => {
  it("한 변 3칸 육각형은 54칸, 위·아래 삼각형이 반반, 한 변 1칸은 6칸", () => {
    const f = tri.frame(3);
    expect(f).toHaveLength(54);
    expect(f.filter(isUp)).toHaveLength(27);
    expect(tri.frame(1)).toHaveLength(6);
  });

  it("이웃 3개, 위 삼각형의 이웃은 모두 아래 삼각형", () => {
    const up: Cell = [1, 1];
    expect(isUp(up)).toBe(true);
    expect(tri.neighbors(up)).toHaveLength(3);
    for (const n of tri.neighbors(up)) expect(isUp(n)).toBe(false);
  });

  it("60도 돌리면 위·아래가 바뀌고, 세 번(180도) 돌리면 원점 대칭", () => {
    const c: Cell = [4, 1];
    expect(isUp(tri.rotate(c))).toBe(!isUp(c));
    let d: Cell = c;
    for (let i = 0; i < 3; i++) d = tri.rotate(d);
    expect(d).toEqual([-4, -1]);
  });

  it("시계 방향: 오른쪽에 있던 칸은 돌린 뒤 아래쪽(화면 y+)으로 간다", () => {
    const c: Cell = [4, 1];
    const before = tri.center(c);
    const after = tri.center(tri.rotate(c));
    // 원점 기준 각도가 화면에서 시계 방향(아래쪽 y+로 도는 쪽)으로 60도 늘어난다
    const angle = (p: { x: number; y: number }) => Math.atan2(p.y, p.x);
    const diff = (angle(after) - angle(before) + 2 * Math.PI) % (2 * Math.PI);
    expect(diff).toBeCloseTo(Math.PI / 3, 6);
  });

  it("꼭짓점 셋, 가운데는 꼭짓점의 평균", () => {
    for (const c of tri.frame(2)) {
      const pts = tri.corners(c);
      expect(pts).toHaveLength(3);
      const cx = (pts[0]!.x + pts[1]!.x + pts[2]!.x) / 3;
      const cy = (pts[0]!.y + pts[1]!.y + pts[2]!.y) / 3;
      expect(tri.center(c).x).toBeCloseTo(cx, 9);
      expect(tri.center(c).y).toBeCloseTo(cy, 9);
    }
  });

  it("막대: 세 방향 띠 중 하나에 다 들어간다", () => {
    // 위 (0,0) = [1,1], 아래 (0,0) = [2,2], 위 (1,0) = [4,1]: j가 같은 띠
    expect(
      isBar(tri, [
        [1, 1],
        [2, 2],
        [4, 1],
      ]),
    ).toBe(true);
    // 3칸은 늘 막대다. 위 (0,0)과 이웃 셋 모두: 큰 삼각형
    expect(
      isBar(tri, [
        [1, 1],
        [2, 2],
        [-1, 2],
      ]),
    ).toBe(true);
    expect(
      isBar(tri, [
        [1, 1],
        [2, 2],
        [-1, 2],
        [2, -1],
      ]),
    ).toBe(false);
  });
});
