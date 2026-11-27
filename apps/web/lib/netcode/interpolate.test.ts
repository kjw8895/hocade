// M4-2: 스냅샷 버퍼 (보간 계수 lerpFactor는 packages/shared/netcode.test.ts)
import { RENDER_DELAY_MS } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { CLOCK_WINDOW, createSnapshotBuffer } from "./interpolate";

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

  it("만들어진 시각은 틱 번호로 잡는다: 도착이 들쭉날쭉해도 틱마다 정확히 틱 간격씩 (예측이 흔들리지 않게)", () => {
    const b = createSnapshotBuffer(100, 20, 50);
    // 서버는 1000 + 50×tick에 만들고, 전달은 0~40ms씩 들쭉날쭉 늦는다
    const jitter = [10, 0, 35, 5, 40, 20, 0, 25, 15, 30];
    jitter.forEach((j, tick) => b.push(tick, tick, 1000 + 50 * tick + j));
    const out = b.due(10_000);
    // 지연 0인 표본(tick 1)이 온 뒤부터는 늘 서버 시각 그대로라 간격이 정확히 50.
    // 그 전(tick 0)은 아직 덜 늦은 표본이 없어 받은 시각으로 잡힌다 (지나간 것을 고치지는 않는다)
    const made = out.map((p) => p.madeAt).slice(1);
    expect(out[0]!.madeAt).toBe(1010);
    expect(made.slice(1).map((m, i) => m - made[i]!)).toEqual(Array(made.length - 1).fill(50));
    expect(made.at(-1)).toBe(1000 + 50 * 9);
    expect(out.every((p) => p.dueAt === p.madeAt + 100)).toBe(true);
  });

  it("만들어진 시각은 받은 시각보다 늦지 않다 (아직 덜 늦은 표본이 없을 때도)", () => {
    const b = createSnapshotBuffer(100, 20, 50);
    b.push(1, "a", 1080);
    expect(b.due(5000)[0]).toMatchObject({ madeAt: 1080, dueAt: 1180 });
  });

  it("서버 틱이 조금씩 밀리면 최근 표본만 보므로 따라간다", () => {
    const b = createSnapshotBuffer(100, 1000, 50);
    // 처음 20개는 정확히, 그다음부터 서버가 틱마다 2ms씩 늦어진다
    for (let tick = 0; tick < 60; tick++) {
      const late = tick < CLOCK_WINDOW ? 0 : (tick - CLOCK_WINDOW) * 2;
      b.push(tick, tick, 1000 + 50 * tick + late);
    }
    const last = b.due(100_000).at(-1)!;
    const arrivedAt = 1000 + 50 * 59 + (59 - CLOCK_WINDOW) * 2;
    // 받은 시각 근처(창 안의 가장 이른 표본만큼만 앞)이고 한참 옛날로 잡지 않는다
    expect(arrivedAt - last.madeAt).toBeLessThanOrEqual(2 * CLOCK_WINDOW);
    expect(last.madeAt).toBeLessThanOrEqual(arrivedAt);
  });

  it("tickMs를 주지 않으면 받은 시각을 만들어진 시각으로 본다", () => {
    const b = createSnapshotBuffer(100);
    b.push(3, "c", 1234);
    expect(b.due(5000)[0]).toMatchObject({ madeAt: 1234, dueAt: 1334 });
  });

  it("clear 뒤에는 시계 표본도 새로 모은다 (라운드마다 틱이 0부터)", () => {
    const b = createSnapshotBuffer(100, 20, 50);
    b.push(10, "old", 1500); // offset 1000
    b.due(2000);
    b.clear();
    b.push(1, "new", 9050); // 새 라운드: offset 9000
    expect(b.due(20_000)[0]).toMatchObject({ madeAt: 9050 });
  });
});
