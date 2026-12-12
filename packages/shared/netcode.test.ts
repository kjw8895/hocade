// M4-2: 두 스냅샷 사이 위치 계산
import { describe, expect, it } from "vitest";
import type { BoardRules, LaneRules } from "./game";
import {
  DEFAULT_TICK_RATE,
  hasSharedBoard,
  isIdle,
  laneArriveStep,
  laneParticipants,
  laneTiming,
  lerpFactor,
  shareMove,
  touchLaneEvent,
} from "./netcode";

const TICK = 1000 / DEFAULT_TICK_RATE; // 50ms

describe("lerpFactor", () => {
  /** 10에서 20으로 가는 값을 now 시점에 그리면 */
  const at = (now: number) => 10 + (20 - 10) * lerpFactor(1000, now, TICK);

  it("시간 비율만큼 두 스냅샷 사이를 채운다", () => {
    expect(at(1000)).toBe(10);
    expect(at(1012.5)).toBe(12.5);
    expect(at(1025)).toBe(15);
    expect(at(1050)).toBe(20);
  });

  it("다음 스냅샷이 늦어도 앞질러 가지 않는다", () => {
    expect(at(1200)).toBe(20);
    expect(lerpFactor(1000, 1200, TICK)).toBe(1);
  });

  it("시계가 뒤로 가도 0 아래로 내려가지 않는다", () => {
    expect(lerpFactor(1000, 900, TICK)).toBe(0);
  });

  it("틱 간격이 0이거나 음수면 보간하지 않는다 (마지막 값 그대로)", () => {
    expect(lerpFactor(1000, 1010, 0)).toBe(1);
    expect(lerpFactor(1000, 1010, -5)).toBe(1);
  });

  it("상수는 ARCHITECTURE §7 값과 같다", () => {
    expect(DEFAULT_TICK_RATE).toBe(20);
  });
});

describe("isIdle (가만히 있으면 입력을 만들지 않는다)", () => {
  it("움직임·버튼이 없으면 가만히", () => {
    for (const i of [
      {},
      { move: { x: 0, y: 0 } },
      { action1: false, run: false },
      null,
      undefined,
    ]) {
      expect(isIdle(i)).toBe(true);
    }
  });

  it("움직이거나 버튼이 눌렸거나 에지 목록이 있으면 아니다", () => {
    for (const i of [
      { move: { x: 1, y: 0 } },
      { move: { x: 0, y: -0.5 } },
      { action1: true },
      { dirs: ["left"] },
    ]) {
      expect(isIdle(i)).toBe(false);
    }
  });
});

describe("판형 공유 판 (M5-85)", () => {
  const base: BoardRules<object, null, null, number[]> = {
    config: () => ({}),
    board: () => null,
    start: () => null,
    move: (_b, p) => p,
    result: () => ({ value: 0 }),
  };
  const rules: BoardRules<object, null, null, number[]> = {
    ...base,
    shared: () => [-1, -1],
    share(_b, sh, who, m) {
      if (m !== 0 && m !== 1) throw new Error("bad");
      const next = [...sh];
      next[m] = who.index;
      return next;
    },
  };

  it("shared·share가 둘 다 있을 때만 공유 판 게임이다", () => {
    expect(hasSharedBoard(rules)).toBe(true);
    expect(hasSharedBoard(base)).toBe(false);
    expect(hasSharedBoard({ ...base, shared: () => [] })).toBe(false);
  });

  it("shareMove는 수를 반영하고, 게임이 던지면 공유 판을 그대로 둔다", () => {
    const sh = [-1, -1];
    expect(shareMove(rules, null, sh, { id: "p", index: 3 }, 1, 0, {})).toEqual([-1, 3]);
    expect(shareMove(rules, null, sh, { id: "p", index: 3 }, "x", 0, {})).toBe(sh);
    expect(shareMove(base, null, sh, { id: "p", index: 3 }, 1, 0, {})).toBe(sh);
  });
});

describe("lane 닿음 판정 (SPEC M5-104, ADR-53)", () => {
  type Dot = { x: number };
  const timing = laneTiming({ tickRate: 60, snapshotRate: 20, durationSec: 60 });
  const rules: Pick<LaneRules<unknown, null, Dot>, "touch" | "apply"> = {
    touch: (_w, a, t, arrive) =>
      Math.abs(a.body.x - t.body.x) <= 1 ? { from: a.id, to: t.id, arrive } : undefined,
    apply: (w) => w,
  };
  const at = (id: string, x: number, step: number) => ({ id, body: { x }, step });

  it("검증 시간 상한은 0.5초 = 60Hz에서 30걸음", () => {
    expect(timing.touchSteps).toBe(30);
  });

  it("닿으면 사건, 멀면 없음", () => {
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 1, 90), 131, timing)).toEqual({
      from: "a",
      to: "b",
      arrive: 131,
    });
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 2, 90), 131, timing)).toBe(
      undefined,
    );
  });

  it("보던 걸음이 상한(30걸음)보다 멀면 닿아도 거절, 경계는 받는다", () => {
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 0, 70), 131, timing)).toBeDefined();
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 0, 69), 131, timing)).toBe(
      undefined,
    );
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 0, 131), 131, timing)).toBe(
      undefined,
    );
  });

  it("자기 자신, touch·apply 없음, 정수가 아닌 걸음, touch가 던짐은 사건 없음", () => {
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("a", 0, 100), 131, timing)).toBe(
      undefined,
    );
    expect(
      touchLaneEvent({ touch: rules.touch }, null, at("a", 0, 100), at("b", 0, 100), 131, timing),
    ).toBe(undefined);
    expect(touchLaneEvent(rules, null, at("a", 0, 100), at("b", 0, 99.5), 131, timing)).toBe(
      undefined,
    );
    const throwing = {
      ...rules,
      touch: () => {
        throw new Error("bad body");
      },
    };
    expect(touchLaneEvent(throwing, null, at("a", 0, 1), at("b", 0, 1), 32, timing)).toBe(
      undefined,
    );
  });

  it("도착 걸음 = 흐른 걸음 + 앞섬 한도(30) + 1, 제한시간 걸음을 넘지 않는다", () => {
    expect(laneArriveStep(100, timing)).toBe(131);
    expect(laneArriveStep(3590, timing)).toBe(3600);
  });

  it("참가자는 id 순서로 (서버·브라우저가 같은 목록)", () => {
    expect(laneParticipants(new Set(["b", "a", "C", "_x"]))).toEqual(["C", "_x", "a", "b"]);
  });
});
