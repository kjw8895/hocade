import { describe, expect, it } from "vitest";
import { createEventBus } from "./events";

describe("createEventBus", () => {
  it("구독한 타입에만 전달", () => {
    const bus = createEventBus();
    const got: unknown[] = [];
    bus.on("score", (p) => got.push(p));
    bus.emit("score", 3);
    bus.emit("other", 9);
    expect(got).toEqual([3]);
  });

  it("왕복: React → 씬 → React", () => {
    const bus = createEventBus();
    bus.on("ping", (n) => bus.emit("pong", (n as number) + 1));
    const got: unknown[] = [];
    bus.on("pong", (p) => got.push(p));
    bus.emit("ping", 1);
    expect(got).toEqual([2]);
  });

  it("해제 후에는 받지 않는다", () => {
    const bus = createEventBus();
    const got: unknown[] = [];
    const off = bus.on("e", (p) => got.push(p));
    bus.emit("e", 1);
    off();
    bus.emit("e", 2);
    expect(got).toEqual([1]);
  });

  it("clear는 모든 구독을 지운다", () => {
    const bus = createEventBus();
    const got: unknown[] = [];
    bus.on("a", (p) => got.push(p));
    bus.on("b", (p) => got.push(p));
    bus.clear();
    bus.emit("a", 1);
    bus.emit("b", 2);
    expect(got).toEqual([]);
  });

  it("핸들러 안에서 해제해도 같은 emit의 다른 핸들러는 받는다", () => {
    const bus = createEventBus();
    const got: string[] = [];
    const offA = bus.on("e", () => {
      got.push("a");
      offA();
    });
    bus.on("e", () => got.push("b"));
    bus.emit("e");
    bus.emit("e");
    expect(got).toEqual(["a", "b", "b"]);
  });
});
