import type { GameManifest, RealtimeRules } from "@hocade/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLocalLoop } from "./localLoop";

// 1초 동안 입력의 x만큼 움직이고, x가 3 이상이면 끝나는 더미 게임
interface S {
  x: number;
}
const manifest = {
  id: "dummy",
  version: 1,
  kind: "realtime",
  players: { min: 1, max: 1 },
  difficulties: ["normal"],
  defaultDifficulty: "normal",
  durationSec: 60,
  scoring: { metric: "points", order: "desc", tieBreak: "shared" },
  input: { actions: ["move"] },
  stage: "light",
  platforms: { keyboard: true, touch: true },
  tickRate: 20,
  tags: [],
  status: "hidden",
} satisfies GameManifest;
const rules: RealtimeRules<unknown, S, { dx: number }> = {
  config: () => ({}),
  init: () => ({ x: 0 }),
  step: (s, inputs) => ({ x: s.x + (inputs.p0?.dx ?? 0) }),
  isOver: (s) => s.x >= 3,
  ranking: (s) => [{ playerId: "p0", rank: 1, value: s.x }],
  encode: (s) => ({ ...s }),
  decode: (d) => d as S,
};

describe("createLocalLoop", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const make = () => {
    const onEnd = vi.fn();
    const loop = createLocalLoop({
      manifest,
      rules,
      players: [{ id: "p0", index: 0 }],
      me: "p0",
      seed: 1,
      onEnd,
    });
    return { loop, onEnd };
  };

  it("구독하면 즉시 현재 상태, 이후 틱마다 스냅샷", () => {
    const { loop } = make();
    const snaps: unknown[] = [];
    loop.net.onSnapshot((s) => snaps.push(s));
    expect(snaps).toEqual([{ x: 0 }]);
    loop.start();
    vi.advanceTimersByTime(100); // 50ms × 2틱
    expect(snaps).toEqual([{ x: 0 }, { x: 0 }, { x: 0 }]);
  });

  it("최신 입력으로 step하고, 끝나면 멈추고 순위를 넘긴다", () => {
    const { loop, onEnd } = make();
    loop.start();
    loop.net.send({ dx: 1 });
    vi.advanceTimersByTime(50 * 5);
    expect(loop.peek()).toEqual({ x: 3 });
    expect(onEnd).toHaveBeenCalledExactlyOnceWith([{ playerId: "p0", rank: 1, value: 3 }]);
  });

  it("틱 사이에 눌렀다 뗀 버튼도 다음 틱에 한 번 눌린 것으로 전달", () => {
    const seen: unknown[] = [];
    const loop = createLocalLoop({
      manifest,
      rules: { ...rules, step: (s, inputs) => (seen.push(inputs.p0), s) },
      players: [{ id: "p0", index: 0 }],
      me: "p0",
      seed: 1,
      onEnd: () => {},
    });
    loop.start();
    loop.net.send({ dx: 0, action1: true } as never);
    loop.net.send({ dx: 0, action1: false } as never);
    vi.advanceTimersByTime(50);
    vi.advanceTimersByTime(50);
    expect(seen).toEqual([
      { dx: 0, action1: true },
      { dx: 0, action1: false },
    ]);
  });

  it("stop하면 더 이상 진행하지 않는다", () => {
    const { loop } = make();
    loop.start();
    loop.net.send({ dx: 1 });
    vi.advanceTimersByTime(50);
    loop.stop();
    vi.advanceTimersByTime(500);
    expect(loop.peek()).toEqual({ x: 1 });
  });

  it("구독 해제 후에는 스냅샷을 받지 않는다", () => {
    const { loop } = make();
    const snaps: unknown[] = [];
    const off = loop.net.onSnapshot((s) => snaps.push(s));
    off();
    loop.start();
    vi.advanceTimersByTime(100);
    expect(snaps).toHaveLength(1);
  });
});
