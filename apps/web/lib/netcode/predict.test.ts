// M4-15·M4-16·M4-21·M4-22: 예측과 입력 만들기 도우미 (ADR-23, ADR-26, ADR-28)
import { MAX_REWIND_TICKS, type RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { latchButtons, predictWorld, type Rewind } from "./predict";

/** 틱마다 받은 입력 한 벌을 기록하는 더미: 어떤 입력이 어떤 순서로 쓰였는지 본다 */
type Log = string[];
const rules = {
  step: (s: Log, frame: Record<string, unknown>) => [...s, JSON.stringify(frame)],
} as unknown as RealtimeRules;
const run = (mine: unknown[], ticks: number, moving: boolean) =>
  (
    predictWorld(
      rules,
      [],
      "me",
      mine.map((input) => ({ input })),
      ticks,
      moving,
      50,
    ) as Log
  ).map((f) => JSON.parse(f));

describe("predictWorld", () => {
  it("내 입력을 순서대로 한 틱씩 쓰고, 상대에게는 입력을 주지 않는다 (외삽하지 않는다, ADR-26)", () => {
    expect(run(["a", "b"], 2, true)).toEqual([{ me: "a" }, { me: "b" }]);
  });

  it("움직이는 중에는 모자란 틱을 내 입력 앞에 둔다 (내 입력이 가는 동안 서버는 입력 없이 진행)", () => {
    expect(run(["a"], 3, true)).toEqual([{}, {}, { me: "a" }]);
  });

  it("멈춘 뒤에는 모자란 틱을 내 입력 뒤에 둔다", () => {
    expect(run(["a", "stop"], 4, false)).toEqual([{ me: "a" }, { me: "stop" }, {}, {}]);
  });

  it("틱 수가 내 입력보다 적어도 내 입력은 모두 쓴다", () => {
    expect(run(["a", "b", "c"], 1, true)).toEqual([{ me: "a" }, { me: "b" }, { me: "c" }]);
  });

  it("0틱이면 서버 상태 그대로", () => {
    expect(run([], 0, false)).toEqual([]);
  });
});

describe("predictWorld 되감기 (M4-22, ADR-28): 서버 room/realtimeRound.ts views와 같은 규칙", () => {
  // 상태 = 서버 틱 번호. step은 views로 받은 상태(틱 번호)를 사람마다 남긴다
  type S = { tick: number; seen: Record<string, number>[] };
  const seenRules = {
    step: (s: S, _f: unknown, _dt: number, _r: unknown, views?: Record<string, S>) => ({
      tick: s.tick + 1,
      seen: [
        ...s.seen,
        Object.fromEntries(Object.entries(views ?? {}).map(([id, v]) => [id, v.tick])),
      ],
    }),
  } as unknown as RealtimeRules;
  const BASE = 20;
  /** 받은 서버 상태: 틱 번호 그대로 (바탕 이하만) */
  const rewind = (lags: Record<string, number>): Rewind => ({
    baseTick: BASE,
    lags,
    at: (t) => (t <= BASE ? { tick: t, seen: [] } : undefined),
  });
  const seen = (
    mine: { input: unknown; view?: number }[],
    ticks: number,
    moving: boolean,
    lags: Record<string, number>,
  ) =>
    (
      predictWorld(
        seenRules,
        { tick: BASE, seen: [] },
        "me",
        mine,
        ticks,
        moving,
        50,
        rewind(lags),
      ) as S
    ).seen;

  it("틱 n의 판정에 사람마다 (n − lag) 상태를 넘긴다: 내 lag는 n − 그 틱 내 입력의 view, 상대는 스냅샷의 lag", () => {
    // 틱 21에 쓰일 내 입력의 view 17 → lag 4
    expect(seen([{ input: "a", view: 17 }], 1, true, { you: 3 })).toEqual([{ you: 18, me: 17 }]);
  });

  it("내 입력 앞의 빈 틱은 서버가 지금 쓰는 내 lag, 뒤의 빈 틱은 마지막 내 입력의 lag (서버와 같다)", () => {
    const a = { input: "a", view: 17 };
    // 움직이는 중: 빈 틱 21(서버 lag 2 → 19) → 내 입력 틱 22(lag 22 − 17 = 5 → 17)
    expect(seen([a], 2, true, { me: 2 })).toEqual([{ me: 19 }, { me: 17 }]);
    // 멈춘 뒤: 내 입력 틱 21(lag 4 → 17) → 빈 틱 22도 lag 4 (→ 18)
    expect(seen([a], 2, false, { me: 2 })).toEqual([{ me: 17 }, { me: 18 }]);
  });

  it("lag가 0인 사람, view가 없는 내 입력은 views에 넣지 않는다 (지금 상태로 판정)", () => {
    expect(seen([{ input: "a" }], 1, true, { you: 0 })).toEqual([{}]);
    expect(seen([{ input: "a", view: 21 }], 1, true, {})).toEqual([{}]);
  });

  it(`lag는 서버와 같이 MAX_REWIND_TICKS까지만`, () => {
    expect(seen([{ input: "a", view: 0 }], 1, true, {})).toEqual([{ me: 21 - MAX_REWIND_TICKS }]);
  });

  it("되감을 틱이 바탕보다 뒤면 이번 예측의 그 틱 상태를 쓴다 (서버 상태를 아직 못 받았다)", () => {
    // 바탕 20에서 4틱: 틱 24의 상대 lag 1 → 틱 23 = 이번 예측 3번째 상태
    expect(seen([], 4, false, { you: 1 }).at(-1)).toEqual({ you: 23 });
  });
});

describe("latchButtons (틱 사이 탭을 그 틱에 담는다)", () => {
  it("지난 틱 이후 눌린 버튼을 true로 덮어쓴다", () => {
    expect(latchButtons({ move: { x: 1 }, action1: false }, new Set(["action1"]))).toEqual({
      move: { x: 1 },
      action1: true,
    });
  });

  it("눌린 게 없으면 그대로", () => {
    const i = { action1: false };
    expect(latchButtons(i, new Set())).toBe(i);
  });
});
