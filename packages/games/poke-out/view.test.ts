// M4-23: 타격 정지를 언제 끝내는가 (SPEC Q68·Q69). 위치를 건드리지 않으므로 끝나는 조건만 고정한다
import { describe, expect, it } from "vitest";
import { type Body, DEFAULT_CONFIG as C, rules } from "./rules";
import { HITSTOP_MAX_MS, hitAt, hitstopOver, SAME_HIT_MS } from "./view";

const base = (): Body =>
  rules.init(
    [
      { id: "me", index: 0 },
      { id: "you", index: 1 },
    ],
    { int: () => 1 } as never,
    rules.config("normal"),
  ).bodies[1]!;
/** t − elapsedMs에 맞아 elapsedMs만큼 지난 몸 (넉백 200ms, 스턴 600ms) */
const hitBody = (elapsedMs: number): Body => ({
  ...base(),
  stunMs: Math.max(0, C.stunMs - elapsedMs),
  knockMs: Math.max(0, C.knockbackMs - elapsedMs),
  kvx: 0.01,
});
const idle = (): Body => ({ ...base(), stunMs: 0, knockMs: 0 });

// 예측: 시각 1000에 맞음 (지금 예측 시각 1100). 흔들기는 화면 시각 5000에 시작
const hit = 1000;
const stop = { hit, since: 5000 };
const predicted = { body: hitBody(100), t: 1100 };

describe("타격 정지 (M4-23)", () => {
  it("예측의 맞은 시각은 hitAt과 같다 (흔들기 시작에 쓰는 값)", () => {
    expect(hitAt(predicted.body, predicted.t)).toBe(hit);
  });

  it("그린 몸(과거 상태)이 아직 명중 전이면 이어 간다", () => {
    expect(hitstopOver(stop, 5150, predicted, { body: idle(), t: 900 })).toBe(false);
  });

  it("그린 몸에 같은 명중이 나오면 끝난다 — 한두 틱 어긋나도 같은 명중이다", () => {
    expect(hitstopOver(stop, 5150, predicted, { body: hitBody(0), t: 1000 })).toBe(true);
    // 서버에서는 한 틱(50ms) 늦게 맞았다
    expect(hitstopOver(stop, 5150, predicted, { body: hitBody(0), t: 1050 })).toBe(true);
  });

  it("그린 몸이 넉백을 지나 스턴만 남았어도(따라잡으며 건너뜀) 같은 명중으로 보고 끝난다", () => {
    expect(hitstopOver(stop, 5150, predicted, { body: hitBody(300), t: 1300 })).toBe(true);
  });

  it("그린 몸의 스턴이 예전 명중 것이면 이어 간다 (SAME_HIT_MS 밖)", () => {
    const older = { body: hitBody(SAME_HIT_MS + 100), t: 900 }; // 시각 600에 맞음
    expect(hitstopOver(stop, 5150, predicted, older)).toBe(false);
  });

  it("예측에서 명중이 사라지면(서버가 빗나감으로 고침) 끝난다", () => {
    expect(hitstopOver(stop, 5150, { body: idle(), t: 1150 }, { body: idle(), t: 950 })).toBe(true);
  });

  it("예측의 명중이 다른 명중으로 바뀌면 끝난다", () => {
    const other = { body: hitBody(0), t: 1400 }; // 시각 1400에 새로 맞음
    expect(hitstopOver(stop, 5150, other, { body: idle(), t: 950 })).toBe(true);
  });

  it(`${HITSTOP_MAX_MS}ms가 지나면 과거 상태가 안 따라와도 끝난다`, () => {
    const drawn = { body: idle(), t: 900 };
    expect(hitstopOver(stop, 5000 + HITSTOP_MAX_MS - 1, predicted, drawn)).toBe(false);
    expect(hitstopOver(stop, 5000 + HITSTOP_MAX_MS, predicted, drawn)).toBe(true);
  });

  it("그린 몸이 떨어졌거나 없으면 끝난다", () => {
    expect(hitstopOver(stop, 5150, predicted, { body: { ...idle(), outAt: 950 }, t: 950 })).toBe(
      true,
    );
    expect(hitstopOver(stop, 5150, predicted, { body: undefined, t: 950 })).toBe(true);
  });

  it("예측으로 그리는 몸(나·허수아비)은 그린 몸 = 예측이라 바로 끝난다", () => {
    expect(hitstopOver(stop, 5000, predicted, predicted)).toBe(true);
  });
});
