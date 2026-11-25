import { describe, expect, it } from "vitest";
import { createRng } from "./rng";

const take = (n: number, f: () => number) => Array.from({ length: n }, f);

describe("createRng", () => {
  it("같은 시드 → 같은 수열", () => {
    const a = createRng(12345);
    const b = createRng(12345);
    expect(take(100, a.next)).toEqual(take(100, b.next));
  });

  it("다른 시드 → 다른 수열", () => {
    expect(take(10, createRng(1).next)).not.toEqual(take(10, createRng(2).next));
  });

  // 알고리즘이 바뀌면 서버·클라이언트 결과가 어긋난다. 이 값이 바뀌면 모든 게임 manifest.version을 올린다
  it("mulberry32 기준값 고정 (시드 1)", () => {
    expect(take(3, createRng(1).next)).toEqual([
      0.6270739405881613, 0.002735721180215478, 0.5274470399599522,
    ]);
  });

  it("next()는 [0, 1) 범위", () => {
    const rng = createRng(7);
    for (const v of take(10_000, rng.next)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("시드 정규화: 음수·소수는 32비트 부호 없는 정수로", () => {
    expect(take(5, createRng(-1).next)).toEqual(take(5, createRng(4294967295).next));
    expect(take(5, createRng(1.9).next)).toEqual(take(5, createRng(1).next));
    expect(createRng(-1).getState()).toBe(4294967295);
  });

  it("유한하지 않은 시드는 거부", () => {
    expect(() => createRng(Number.NaN)).toThrow(RangeError);
    expect(() => createRng(Infinity)).toThrow(RangeError);
  });

  it("getState/setState로 저장 후 이어서 같은 수열", () => {
    const a = createRng(99);
    take(37, a.next);
    const saved = a.getState();
    const expected = take(20, a.next);

    const b = createRng(0);
    b.setState(saved);
    expect(take(20, b.next)).toEqual(expected);
  });

  describe("int", () => {
    it("양 끝 포함, 범위 안의 모든 값이 나온다", () => {
      const rng = createRng(3);
      const seen = new Set(take(2_000, () => rng.int(1, 6)));
      expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    });

    it("min = max면 항상 그 값", () => {
      const rng = createRng(3);
      expect(take(10, () => rng.int(4, 4))).toEqual(Array(10).fill(4));
    });

    it("음수 범위", () => {
      const rng = createRng(5);
      const seen = new Set(take(1_000, () => rng.int(-2, 1)));
      expect([...seen].sort((x, y) => x - y)).toEqual([-2, -1, 0, 1]);
    });

    it("잘못된 범위는 거부", () => {
      const rng = createRng(1);
      expect(() => rng.int(5, 1)).toThrow(RangeError);
      expect(() => rng.int(0.5, 2)).toThrow(RangeError);
    });
  });

  describe("pick / shuffle", () => {
    it("pick은 배열 안의 값, 빈 배열은 거부", () => {
      const rng = createRng(8);
      const items = ["a", "b", "c"] as const;
      const seen = new Set(Array.from({ length: 200 }, () => rng.pick(items)));
      expect([...seen].sort()).toEqual(["a", "b", "c"]);
      expect(() => rng.pick([])).toThrow(RangeError);
    });

    it("shuffle은 원본을 바꾸지 않고 같은 원소의 순열을 돌려준다", () => {
      const rng = createRng(11);
      const src = [1, 2, 3, 4, 5, 6, 7, 8];
      const out = rng.shuffle(src);
      expect(src).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect([...out].sort((x, y) => x - y)).toEqual(src);
      expect(out).not.toEqual(src);
    });

    it("같은 시드 → 같은 섞기 결과", () => {
      expect(createRng(42).shuffle([1, 2, 3, 4, 5])).toEqual(
        createRng(42).shuffle([1, 2, 3, 4, 5]),
      );
    });
  });
});
