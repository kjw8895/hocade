// M4-2: 스냅샷 버퍼 (보간 계수 lerpFactor는 packages/shared/netcode.test.ts)
import { RENDER_DELAY_MS } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createSnapshotBuffer } from "./interpolate";

describe("스냅샷 버퍼", () => {
  it("받은 뒤 RENDER_DELAY_MS가 지나야 내보낸다 (상대는 100ms 과거를 그린다)", () => {
    const b = createSnapshotBuffer();
    b.push(1, "a", 1000);
    expect(b.due(1000 + RENDER_DELAY_MS - 1)).toEqual([]);
    expect(b.due(1000 + RENDER_DELAY_MS).map((p) => p.s)).toEqual(["a"]);
    expect(b.size()).toBe(0);
  });

  it("들어온 순서대로 내보내고 한 번 내보낸 것은 다시 나오지 않는다", () => {
    const b = createSnapshotBuffer(100);
    b.push(1, "a", 1000);
    b.push(2, "b", 1050);
    expect(b.due(1150).map((p) => p.tick)).toEqual([1, 2]);
    expect(b.due(1200)).toEqual([]);
  });

  it("늦게 도착한 뒤처진 tick은 버린다", () => {
    const b = createSnapshotBuffer(100);
    b.push(5, "e", 1000);
    b.push(4, "d", 1010); // 재정렬되어 늦게 온 것
    expect(b.due(1200).map((p) => p.tick)).toEqual([5]);
  });

  it("이미 내보낸 tick이 다시 와도 버린다", () => {
    const b = createSnapshotBuffer(100);
    b.push(1, "a", 1000);
    b.due(1100);
    b.push(1, "a", 1110);
    expect(b.due(1300)).toEqual([]);
  });

  it("탭이 백그라운드였다가 돌아오면 과거를 재생하지 않고 최신으로 건너뛴다", () => {
    const b = createSnapshotBuffer(100, 3);
    for (let tick = 1; tick <= 10; tick++) b.push(tick, tick, 1000 + tick);
    expect(b.due(2000).map((p) => p.s)).toEqual([10]);
  });

  it("clear 뒤에는 다시 1번 tick부터 받는다 (라운드가 바뀐다)", () => {
    const b = createSnapshotBuffer(100);
    b.push(7, "old", 1000);
    b.due(1100);
    b.clear();
    b.push(1, "new", 2000);
    expect(b.due(2100).map((p) => p.s)).toEqual(["new"]);
  });
});
