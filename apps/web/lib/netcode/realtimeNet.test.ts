// M4-3·M4-4·M4-15·M4-16·M4-19·M4-21: 예측·과거 상태와 입력 전송 (ARCHITECTURE §7, SPEC Q54·Q60·Q66, ADR-23·ADR-26·ADR-27)
// 입력은 틱마다 하나씩 보내고, 나·허수아비는 가장 최근 스냅샷에서 지금 시점까지 rules.step으로 예측하고,
// 상대는 받은 스냅샷을 INTERP_TICKS틱 늦게 따라간다
import { games } from "@hocade/games";
import { INPUT_BATCH, JITTER_TARGET, MAX_QUEUE, MAX_REWIND_TICKS, rewindLag } from "@hocade/shared";
import type { GameManifest, RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { INTERP_TICKS, MAX_AHEAD_TICKS, createRealtimeNet, type SnapIn } from "./realtimeNet";

// 더미 B형 게임: 사람마다 move.x만큼 움직이는 1차원 말. auto는 입력 없이 틱마다 STEP씩 가는 사물(허수아비처럼)
interface State {
  pos: Record<string, number>;
  auto?: number;
}
type Input = { move?: { x: number }; action1?: boolean };
const SPEED = 10; // 단위/초 → 틱(50ms)당 0.5
const STEP = (SPEED * 50) / 1000;

const rules: RealtimeRules<unknown, State, Input> = {
  config: () => ({}),
  init: (players) => ({ pos: Object.fromEntries(players.map((p) => [p.id, 0])) }),
  step: (state, inputs, dtMs) => {
    const pos = { ...state.pos };
    for (const [id, i] of Object.entries(inputs)) {
      pos[id] = (pos[id] ?? 0) + ((i?.move?.x ?? 0) * SPEED * dtMs) / 1000;
    }
    return state.auto === undefined ? { pos } : { pos, auto: state.auto + (SPEED * dtMs) / 1000 };
  },
  isOver: () => false,
  ranking: () => [],
  encode: (s) =>
    s.auto === undefined ? { pos: { ...s.pos } } : { pos: { ...s.pos }, auto: s.auto },
  decode: (d) => d as State,
};

const manifest = { id: "dummy", tickRate: 20 } as unknown as GameManifest;
const right = { move: { x: 1 } };
const left = { move: { x: -1 } };
const still = { move: { x: 0 } };

function setup() {
  const sent: { seq: number; i: unknown[] }[] = [];
  const got: State[] = [];
  const net = createRealtimeNet({
    rules: rules as RealtimeRules,
    manifest,
    me: "me",
    send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
    autoTick: false, // 타이머 대신 tick을 직접
  });
  net.net.onSnapshot((s) => got.push(s as State));
  return { net, sent, got, pos: (id = "me") => got.at(-1)!.pos[id] };
}

const snap = (tick: number, pos: Record<string, number>, extra: Partial<SnapIn> = {}) => ({
  tick,
  s: { pos },
  ...extra,
});

describe("입력 전송 (ADR-23)", () => {
  it("움직이는 동안 틱마다 입력 하나를 바로 보낸다 (INPUT_BATCH 1, Q65)", () => {
    const { net, sent } = setup();
    expect(INPUT_BATCH).toBe(1);
    net.net.send(right);
    for (let i = 0; i < 3; i++) net.tick();
    expect(sent).toEqual([
      { seq: 1, i: [right] },
      { seq: 2, i: [right] },
      { seq: 3, i: [right] },
    ]);
  });

  it("가만히 있으면 만들지도 보내지도 않는다 (멈춘 첫 틱만 보내 서버가 바로 멈춘다)", () => {
    const { net, sent } = setup();
    for (let i = 0; i < 10; i++) net.tick(); // 처음부터 가만히
    expect(sent).toEqual([]);
    net.net.send(right);
    net.tick();
    net.net.send(still);
    for (let i = 0; i < 10; i++) net.tick();
    // 움직인 1틱 + 멈춘 첫 틱, 그 뒤로는 0건
    expect(sent).toEqual([
      { seq: 1, i: [right] },
      { seq: 2, i: [still] },
    ]);
  });

  it("틱 사이에 눌렀다 뗀 버튼도 그 틱 입력에 담는다 (짧은 탭이 씹히지 않게)", () => {
    const { net, sent } = setup();
    net.net.send({ action1: true });
    net.net.send({ action1: false });
    net.tick();
    net.tick();
    expect(sent[0]!.i).toEqual([{ action1: true }]);
    expect(sent[1]!.i).toEqual([{ action1: false }]);
  });

  it("입력마다 그 틱 화면에 상대를 그리는 서버 틱(view)을 싣는다 — 스냅샷을 받기 전에는 싣지 않는다 (M4-22)", () => {
    const views: (number | undefined)[] = [];
    const net = createRealtimeNet({
      rules: rules as RealtimeRules,
      manifest,
      me: "me",
      send: (msg) => views.push(msg.view),
      autoTick: false,
    });
    const past: unknown[] = [];
    net.net.onSnapshot((_s, _c, p) => past.push(p));
    net.net.send(right);
    net.tick(); // 아직 스냅샷 없음
    net.receive(snap(10, { me: 0, you: 10 })); // 과거 시점 10 − INTERP_TICKS = 8
    for (let t = 11; t <= 13; t++) {
      net.receive(snap(t, { me: 0, you: t }));
      net.tick();
    }
    // 틱마다 과거 시점이 한 칸씩 나아가고, 그 틱 입력의 view가 그 시점이다 (화면의 상대 = 그 틱 상태)
    expect(views).toEqual([undefined, 9, 10, 11]);
    expect((past.at(-1) as State).pos["you"]).toBe(11);
  });
});

describe("예측 (M4-16·M4-21, ADR-26)", () => {
  it("스냅샷을 받으면 바로 그린다 (늦춰 보여 주지 않는다)", () => {
    const { net, got } = setup();
    net.receive(snap(1, { me: 3 }));
    expect(got).toEqual([{ pos: { me: 3 } }]);
  });

  it("서버가 아직 안 쓴 내 입력을 서버 상태 위에 다시 적용한다", () => {
    const { net, pos } = setup();
    net.net.send(right);
    net.tick(); // seq 1
    net.tick(); // seq 2
    net.tick(); // seq 3
    // 서버는 1번까지 썼다 (ack 1): 5 + 2·3번 = 5 + 2틱
    net.receive(snap(4, { me: 5 }, { ack: { me: 1 } }));
    expect(pos()).toBeCloseTo(5 + 2 * STEP, 9);
  });

  it("입력 틱마다 바로 움직인다 (스냅샷을 기다리지 않는다)", () => {
    const { net, pos } = setup();
    net.receive(snap(1, { me: 0 }));
    net.net.send(right);
    net.tick();
    expect(pos()).toBeCloseTo(STEP, 9);
    net.tick();
    expect(pos()).toBeCloseTo(2 * STEP, 9);
  });

  it("예측에서 상대에게는 입력을 주지 않는다 — 서버 위치 그대로 (외삽하지 않는다, ADR-26)", () => {
    const { net, pos } = setup();
    net.receive(snap(4, { me: 0, you: 10 }));
    for (let i = 0; i < 5; i++) net.tick();
    expect(pos("you")).toBe(10);
  });

  it("입력 없는 사물(허수아비)은 지금 시점까지 진행하고, 스냅샷이 끊기면 MAX_AHEAD_TICKS 넘게 나아가지 않는다", () => {
    const { net, got } = setup();
    net.receive({ tick: 1, s: { pos: {}, auto: 0 } });
    net.tick();
    expect(got.at(-1)!.auto).toBeCloseTo(STEP, 9);
    for (let i = 0; i < 100; i++) net.tick();
    expect(got.at(-1)!.auto).toBeCloseTo(MAX_AHEAD_TICKS * STEP, 9);
  });

  it("늦게 도착한(이미 받은 틱 이하) 스냅샷은 버린다", () => {
    const { net, pos } = setup();
    net.receive(snap(5, { me: 5 }));
    net.receive(snap(4, { me: 4 }));
    expect(pos()).toBe(5);
  });

  it("구독하면 마지막으로 내보낸 스냅샷을 바로 받는다 (씬이 늦게 붙어도 빈 화면이 아니다)", () => {
    const { net } = setup();
    net.receive(snap(1, { me: 3 }));
    const late: unknown[] = [];
    net.net.onSnapshot((s) => late.push(s));
    expect(late).toEqual([{ pos: { me: 3 } }]);
    expect(net.lastSnapshot()).toEqual({ pos: { me: 3 } });
  });

  it("dispose 뒤에는 씬으로 아무것도 보내지 않는다", () => {
    const { net, got } = setup();
    net.dispose();
    net.receive(snap(1, { me: 1 }));
    net.tick();
    expect(got).toHaveLength(0);
  });
});

// ── 실제 네트워크 지연 시뮬레이션 ─────────────────────────

/**
 * 편도 oneWay·흔들림 jitter로 서버와 브라우저를 함께 돌린다. 서버는 room/realtimeRound.ts와 같은 규칙:
 * 내 입력은 줄에 쌓아 틱마다 하나씩 쓰고, 마르면 JITTER_TARGET개가 쌓일 때까지 기다리고, MAX_QUEUE를 넘으면 오래된 것을 버린다.
 * 상대(others)는 서버 틱마다 정해진 입력을 바로 쓴다. 스냅샷에는 ack를 싣는다.
 * 되감기(M4-22)도 같다: 내가 마지막으로 쓴 입력의 lag(쓴 틱 − view)만큼 과거 상태를 views로 넘기고, 스냅샷에 lag를 싣는다.
 * 서버 타이머는 틱마다 0~jitter/15ms씩 늦고, 메시지 전달은 0~jitter ms 흔들린다 (양방향)
 */
function simulate<S>(opts: {
  rules: RealtimeRules;
  start: S;
  oneWay: number;
  jitter: number;
  seed: number;
  presses: [number, unknown][];
  others?: (clock: number) => Record<string, unknown>;
  until: number;
}) {
  let clock = 0;
  let seed = opts.seed;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const delay = () => opts.oneWay + Math.round(rnd() * opts.jitter);
  const toServer: { at: number; seq: number; i: unknown[]; view?: number }[] = [];
  const net = createRealtimeNet({
    rules: opts.rules,
    manifest,
    me: "me",
    autoTick: false,
    send: (m) => toServer.push({ at: clock + delay(), seq: m.seq, i: m.i, view: m.view }),
  });
  const shown: { t: number; s: S; past: S | undefined }[] = [];
  net.net.onSnapshot((s, _c, past) =>
    shown.push({
      t: clock,
      s: opts.rules.decode(s) as S,
      past: past === undefined ? undefined : (opts.rules.decode(past) as S),
    }),
  );

  let server = opts.start as unknown;
  const truth: { t: number; s: S }[] = [];
  let queue: { seq: number; i: unknown; view?: number }[] = [];
  let last = 0;
  let ack: number | undefined;
  let lag = 0;
  const history = new Map<number, unknown>([[0, server]]);
  let buffering = true;
  let tick = 0;
  let nextTickAt = 50;
  const toClient: { at: number; snap: SnapIn }[] = [];
  for (clock = 0; clock <= opts.until; clock += 1) {
    for (const m of toServer.filter((m) => m.at === clock)) {
      m.i.forEach((input, k) => {
        if (m.seq + k <= last) return;
        last = m.seq + k;
        queue.push({ seq: last, i: input, view: m.view });
      });
      if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
    }
    if (clock === nextTickAt) {
      if (buffering && queue.length >= JITTER_TARGET) buffering = false;
      let input: unknown;
      if (!buffering) {
        const e = queue.shift();
        if (e) {
          input = e.i;
          ack = e.seq;
          lag = rewindLag(tick + 1, e.view);
        } else buffering = true;
      }
      const others = opts.others?.(clock) ?? {};
      const frame: Record<string, unknown> = { ...others };
      if (input !== undefined) frame["me"] = input;
      const seen = lag > 0 ? history.get(tick + 1 - lag) : undefined;
      server = opts.rules.step(server, frame, 50, null as never, seen ? { me: seen } : undefined);
      tick += 1;
      history.set(tick, server);
      history.delete(tick - MAX_REWIND_TICKS);
      truth.push({ t: clock, s: server as S });
      toClient.push({
        at: clock + delay(),
        snap: {
          tick,
          s: opts.rules.encode(server),
          ...(ack === undefined ? {} : { ack: { me: ack } }),
          ...(lag > 0 ? { lag: { me: lag } } : {}),
        },
      });
      nextTickAt += 50 + Math.round((rnd() * opts.jitter) / 15);
    }
    for (const p of toClient.filter((p) => p.at === clock)) net.receive(p.snap);
    for (const [t, i] of opts.presses) if (clock === t) net.net.send(i);
    if (clock % 50 === 0) net.tick(); // 브라우저 틱 (서버와 따로 돈다)
  }
  /** 그 시각에 서버가 가진 상태 */
  const serverAt = (t: number) => truth.filter((x) => x.t <= t).at(-1)?.s;
  return { shown, server: server as S, serverAt, truth };
}

describe("실제 네트워크 지연에서 내 캐릭터 (M4-15, ADR-23)", () => {
  const run = (oneWay: number, rndSeed: number) => {
    const r = simulate<State>({
      rules: rules as RealtimeRules,
      start: { pos: { me: 0 } },
      oneWay,
      jitter: 30,
      seed: rndSeed,
      presses: [
        [1005, right], // 톡
        [1085, still],
        [1145, right], // 다시 눌러 달리기
        [1610, left], // 꺾고
        [2010, still], // 멈춤
      ],
      until: 3000,
    });
    return { ...r, shown: r.shown.map((x) => ({ t: x.t, x: x.s.pos["me"] ?? 0 })) };
  };

  /** 오른쪽 구간(꺾기 전)엔 뒤로, 왼쪽 구간(꺾은 뒤 ~ 멈추기 전)엔 앞으로 가는 걸음 수 */
  const backtracks = (shown: { t: number; x: number }[]) =>
    shown.slice(1).filter((s, i) => {
      const d = s.x - shown[i]!.x;
      return s.t < 1610 ? d < -1e-9 : s.t >= 1660 && s.t < 2010 ? d > 1e-9 : false;
    }).length;

  it.each([1, 40, 70, 120])(
    "편도 %ims·흔들림 30ms(서버 타이머도 밀림)에서도 앞뒤로 덜컥거리지 않고, 멈춘 뒤 서버 위치와 같다 (난수 20가지)",
    (oneWay) => {
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { shown, server } = run(oneWay, rndSeed);
        expect(backtracks(shown), `난수 ${rndSeed}`).toBe(0);
        expect(shown.at(-1)!.x, `난수 ${rndSeed}`).toBeCloseTo(server.pos["me"]!, 9);
      }
    },
  );

  it("꺾은 뒤 이전 방향으로 더 가지 않고, 한 번에 한 틱 넘게 튀지 않는다 (편도 70ms)", () => {
    const { shown } = run(70, 3);
    const after = shown.filter((s) => s.t >= 1610);
    expect(Math.max(...after.map((s) => s.x)) - after[0]!.x).toBeLessThan(1e-9);
    const steps = shown.slice(1).map((s, i) => Math.abs(s.x - shown[i]!.x));
    expect(Math.max(...steps)).toBeLessThanOrEqual(STEP + 1e-9);
  });
});

describe("실제 네트워크 지연에서 상대 캐릭터 (M4-21, ADR-26)", () => {
  // 상대는 서버 기준 1000~1800ms 오른쪽, 1800~2400ms 왼쪽, 그 뒤 멈춤. 나는 가만히
  const others = (t: number) => ({
    you: t < 1000 ? still : t < 1800 ? right : t < 2400 ? left : still,
  });
  const run = (oneWay: number, rndSeed: number) => {
    const r = simulate<State>({
      rules: rules as RealtimeRules,
      start: { pos: { me: 0, you: 0 } },
      oneWay,
      jitter: 30,
      seed: rndSeed,
      presses: [],
      others,
      until: 3000,
    });
    // 씬은 상대를 과거 상태(past)로 그린다
    const you = r.shown.filter((x) => x.past).map((x) => ({ t: x.t, x: x.past!.pos["you"]! }));
    return { ...r, you };
  };

  it.each([1, 40, 70, 120])(
    "편도 %ims: 상대는 서버에 실제로 있던 자리만 지나고, 방향을 바꾸거나 멈춰도 한 번에 두 틱 넘게 움직이지 않는다 (난수 20가지)",
    (oneWay) => {
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { you, truth } = run(oneWay, rndSeed);
        const real = new Set(truth.map((x) => x.s.pos["you"]!.toFixed(9)));
        for (const x of you)
          expect(real.has(x.x.toFixed(9)), `난수 ${rndSeed}, ${x.t}ms`).toBe(true);
        // 따라잡을 때만 두 틱, 보통은 한 틱씩 (외삽했다 고치는 튐이 없다)
        const steps = you.slice(1).map((s, i) => Math.abs(s.x - you[i]!.x));
        expect(Math.max(...steps), `난수 ${rndSeed}`).toBeLessThanOrEqual(2 * STEP + 1e-9);
      }
    },
  );

  it.each([1, 40, 70, 120])(
    "편도 %ims: 상대는 (편도 + 흔들림 + INTERP_TICKS + 한 틱) 안쪽만큼 늦게 보인다 (난수 20가지)",
    (oneWay) => {
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { you, serverAt } = run(oneWay, rndSeed);
        const lagTicks = Math.ceil((oneWay + 30) / 50) + INTERP_TICKS + 1;
        for (const x of you.filter((x) => x.t >= 1500 && x.t < 1800)) {
          const truth = serverAt(x.t)!.pos["you"]!;
          // 꾸준히 오른쪽으로 가는 동안: 서버보다 뒤에 있되 lagTicks틱 넘게 뒤처지지 않는다
          expect(truth - x.x, `난수 ${rndSeed}, ${x.t}ms`).toBeGreaterThanOrEqual(-1e-9);
          expect(truth - x.x, `난수 ${rndSeed}, ${x.t}ms`).toBeLessThanOrEqual(
            lagTicks * STEP + 1e-9,
          );
        }
      }
    },
  );

  it("멈춘 뒤에는 서버 위치와 같다 (편도 70ms, 난수 20가지)", () => {
    for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
      const { you, server } = run(70, rndSeed);
      expect(you.at(-1)!.x, `난수 ${rndSeed}`).toBeCloseTo(server.pos["you"]!, 9);
    }
  });
});

describe("과거 상태 따라가기 (M4-21)", () => {
  const pastOf = (seen: unknown[]) => (seen.at(-1) as State).pos["you"];
  const make = () => {
    const pasts: unknown[] = [];
    const net = createRealtimeNet({
      rules: rules as RealtimeRules,
      manifest,
      me: "me",
      send: () => {},
      autoTick: false,
    });
    net.net.onSnapshot((_s, _c, p) => pasts.push(p));
    return { net, pasts };
  };

  it("가장 최근 틱보다 INTERP_TICKS 과거에서 시작해 브라우저 틱마다 한 틱씩 나아간다", () => {
    const { net, pasts } = make();
    for (let t = 0; t <= 5; t++) net.receive(snap(t, { you: t }));
    // 처음 받은 틱 0에서 시작 (0 − 2는 없다)
    expect(pastOf(pasts)).toBe(0);
    net.tick(); // 목표 5 − 2 = 3, 0에서 많이 뒤처져 두 틱
    expect(pastOf(pasts)).toBe(2);
    net.tick();
    expect(pastOf(pasts)).toBe(3); // 목표에 닿으면 한 틱씩
    net.receive(snap(6, { you: 6 }));
    net.tick();
    expect(pastOf(pasts)).toBe(4);
  });

  it("스냅샷이 끊기면 가장 최근 틱에서 멈춘다 (앞질러 가지 않는다)", () => {
    const { net, pasts } = make();
    for (let t = 0; t <= 4; t++) net.receive(snap(t, { you: t }));
    for (let i = 0; i < 20; i++) net.tick();
    expect(pastOf(pasts)).toBe(4);
  });

  it("오래 뒤처지면(탭이 잠깐 백그라운드) 바로 목표로 간다", () => {
    const { net, pasts } = make();
    net.receive(snap(0, { you: 0 }));
    for (let t = 1; t <= 30; t++) net.receive(snap(t, { you: t }));
    net.tick();
    expect(pastOf(pasts)).toBe(30 - INTERP_TICKS);
  });
});

describe("여의봉 되감기: 내 화면에서 맞으면 서버에서도 맞는다 (M4-22, ADR-28)", () => {
  type Body = { id: string; x: number; y: number; fx: number; fy: number; stunMs: number };
  type Poke = { bodies: Body[] };
  const pokeRules = games["poke-out"].rules as unknown as RealtimeRules;
  // 나는 (-2, 0)에서 오른쪽을 보고 가만히, 상대는 x=1에서 위아래로 오간다 (1.25초마다 방향을 바꾼다).
  // 찌르는 순간에 따라 맞기도 하고 빗나가기도 한다
  const start = (): Poke => {
    const s = pokeRules.init(
      [
        { id: "me", index: 0 },
        { id: "you", index: 1 },
      ],
      { int: () => 1 } as never,
      null,
    ) as Poke;
    return {
      ...s,
      bodies: s.bodies.map((b) =>
        b.id === "me" ? { ...b, x: -2, y: 0, fx: 1, fy: 0 } : { ...b, x: 1, y: -2.5, fx: 0, fy: 1 },
      ),
    };
  };
  const sway = (t: number) => ({
    you: { move: { x: 0, y: Math.floor(t / 1250) % 2 === 0 ? 1 : -1 } },
  });
  const stunned = (s: Poke) => s.bodies.find((b) => b.id === "you")!.stunMs > 0;

  /**
   * 찌른 순간 40가지 × 난수 5가지: 내 화면(예측)에서 누른 뒤 (다음 브라우저 틱 + 다 늘어나는 150ms + 한 틱) 안에 맞았는지와
   * 서버에서 맞았는지를 비교한다. 화면에서 늦게 맞은 것(서버 스냅샷으로 고쳐진 것)도 어긋남으로 센다
   */
  const compare = (oneWay: number, jitter: number) => {
    let hits = 0;
    const wrong: string[] = [];
    for (let k = 0; k < 40; k++) {
      const pressAt = 1013 + k * 37;
      for (let rndSeed = 1; rndSeed <= 5; rndSeed++) {
        const { shown, truth } = simulate<Poke>({
          rules: pokeRules,
          start: start(),
          oneWay,
          jitter,
          seed: rndSeed,
          presses: [
            [pressAt, { action1: true }],
            [pressAt + 60, { action1: false }],
          ],
          others: sway,
          until: pressAt + 900,
        });
        const screen = shown.some((x) => x.t > pressAt && x.t <= pressAt + 250 && stunned(x.s));
        const server = truth.some((x) => stunned(x.s));
        if (server) hits++;
        if (screen !== server)
          wrong.push(`${pressAt}ms 난수 ${rndSeed}: 화면 ${screen} 서버 ${server}`);
      }
    }
    return { hits, wrong };
  };

  it.each([1, 40, 70, 120])(
    "편도 %ims, 흔들림 없음: 200번 모두 내 화면 명중과 서버 명중이 같고, 맞은 것은 바로 보인다",
    (oneWay) => {
      const { hits, wrong } = compare(oneWay, 0);
      expect(wrong).toEqual([]);
      expect(hits).toBeGreaterThan(40); // 맞는 경우와 빗나가는 경우가 모두 있다
      expect(hits).toBeLessThan(160);
    },
  );

  // 흔들려 서버 입력 줄이 한 틱 비면, 그 뒤 입력이 예측보다 한 틱 늦게 쓰여 진행 중인 찌르기의 되감기 시점이 한 틱 어긋난다.
  // 경계에 선 상대만 결과가 바뀐다 (2026-11-28 측정: 200번 중 0~2번). 다음 스냅샷에서 서버 결과로 고쳐진다
  it.each([1, 40, 70, 120])("편도 %ims, 흔들림 30ms: 200번 중 어긋남이 1% 이하", (oneWay) => {
    const { hits, wrong } = compare(oneWay, 30);
    expect(wrong.length, wrong.join("\n")).toBeLessThanOrEqual(2);
    expect(hits).toBeGreaterThan(40);
  });
});

describe("여의봉 혼자 모드: 찌르면 허수아비가 바로 밀려난다 (M4-16)", () => {
  type Body = {
    id: string;
    x: number;
    y: number;
    fx: number;
    fy: number;
    knockMs: number;
    attackMs: number;
  };
  type Poke = { bodies: Body[] };
  const poke = games["poke-out"];
  const pokeRules = poke.rules as unknown as RealtimeRules;

  /** 내 몸을 허수아비 바로 아래에 두고 위를 보게 한다 */
  const start = (): Poke => {
    const s = pokeRules.init([{ id: "me", index: 0 }], { int: () => 1 } as never, null) as Poke;
    const d = s.bodies.find((b) => b.id === "dummy-0")!;
    return {
      ...s,
      bodies: s.bodies.map((b) =>
        b.id === "me" ? { ...b, x: d.x, y: d.y + 2, fx: 0, fy: -1 } : b,
      ),
    };
  };

  it.each([1, 70, 120])(
    "편도 %ims: 넉백이 누른 뒤 (여의봉이 다 늘어나는 시간 + 두 틱) 안에 보인다 (난수 20가지)",
    (oneWay) => {
      const PRESS = 1013;
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { shown } = simulate<Poke>({
          rules: pokeRules,
          start: start(),
          oneWay,
          jitter: 30,
          seed: rndSeed,
          presses: [
            [PRESS, { action1: true }],
            [PRESS + 60, { action1: false }],
          ],
          until: 2000,
        });
        const knocked = shown.find((x) => x.s.bodies.find((b) => b.id === "dummy-0")!.knockMs > 0);
        // 찌르기는 다음 브라우저 틱(≤50ms)에 시작하고, 150ms 뒤 다 늘어난 틱에 명중한다
        expect(knocked, `난수 ${rndSeed}`).toBeDefined();
        expect(knocked!.t - PRESS, `난수 ${rndSeed}`).toBeLessThanOrEqual(50 + 150 + 50);
      }
    },
  );
});

describe("씬에 서버가 확인한 상태도 넘긴다 (M4-19)", () => {
  it("예측과 함께 마지막 서버 상태(받은 그대로)를 두 번째 인자로 준다", () => {
    const { net } = setup();
    const seen: [unknown, unknown][] = [];
    net.net.onSnapshot((s, confirmed) => seen.push([s, confirmed]));
    net.receive({ tick: 1, s: { pos: {}, auto: 0 } });
    net.tick();
    net.tick();
    // 예측은 사물을 앞으로 진행하지만, 확인된 상태는 서버가 보낸 틱 1 그대로다
    expect(seen.at(-1)!.slice(0, 2)).toEqual([
      { pos: {}, auto: 2 * STEP },
      { pos: {}, auto: 0 },
    ]);
  });

  it("늦게 구독해도 확인된 상태를 같이 받는다", () => {
    const { net } = setup();
    net.receive(snap(3, { me: 1 }));
    const seen: [unknown, unknown][] = [];
    net.net.onSnapshot((s, confirmed) => seen.push([s, confirmed]));
    expect(seen.map((x) => x.slice(0, 2))).toEqual([[{ pos: { me: 1 } }, { pos: { me: 1 } }]]);
  });

  it("여의봉: 곧 사라질 타일 위의 상대는 예측에서 떨어져도 확인된 상태에서는 살아 있다", () => {
    type Body = { id: string; x: number; y: number; outAt: number | null };
    type Poke = { t: number; startRadius: number; bodies: Body[] };
    const pokeRules = games["poke-out"].rules as unknown as RealtimeRules;
    const s0 = pokeRules.init(
      [
        { id: "me", index: 0 },
        { id: "you", index: 1 },
      ],
      { int: () => 1 } as never,
      null,
    ) as Poke;
    // 첫 타일은 11.5초에 사라진다 (빨간 표시 10초 + 1.5초). 그 100ms 전, 그 타일 위에 상대를 세운다
    const at = (x: number, y: number): Poke => ({
      ...s0,
      t: 11_400,
      bodies: s0.bodies.map((b) => (b.id === "you" ? { ...b, x, y } : b)),
    });
    const outAfter = (st: Poke, n: number) => {
      let x: unknown = st;
      for (let i = 0; i < n; i++) x = pokeRules.step(x, {}, 50, null as never);
      return (x as Poke).bodies.find((b) => b.id === "you")!.outAt !== null;
    };
    let edge: Poke | undefined;
    for (let i = -5; i < 5 && !edge; i++) {
      for (let j = -5; j < 5 && !edge; j++) {
        const st = at(i + 0.5, j + 0.5);
        if (!outAfter(st, 1) && outAfter(st, 4)) edge = st;
      }
    }
    expect(edge).toBeDefined();
    const shown: [Poke, Poke][] = [];
    const net = createRealtimeNet({
      rules: pokeRules,
      manifest: games["poke-out"].manifest,
      me: "me",
      send: () => {},
      autoTick: false,
    });
    net.net.onSnapshot((s, c) =>
      shown.push([pokeRules.decode(s) as Poke, pokeRules.decode(c) as Poke]),
    );
    net.receive({ tick: 1, s: pokeRules.encode(edge!) });
    for (let i = 0; i < 8; i++) net.tick();
    const [predicted, confirmed] = shown.at(-1)!;
    expect(predicted.bodies.find((b) => b.id === "you")!.outAt).not.toBeNull();
    expect(confirmed.bodies.find((b) => b.id === "you")!.outAt).toBeNull();
  });
});
