// M4-3·M4-4·M4-15·M4-16: 판 전체 예측과 입력 전송 (ARCHITECTURE §7, SPEC Q54·Q60, ADR-23·ADR-24)
// 입력은 틱마다 하나씩 만들어 2개씩 묶어 보내고, 예측은 가장 최근 스냅샷에서 판 전체를 지금 시점까지 rules.step으로 진행한다
import { games } from "@hocade/games";
import { INPUT_BATCH, JITTER_TARGET, MAX_QUEUE, isIdle } from "@hocade/shared";
import type { GameManifest, RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { MAX_AHEAD_TICKS, createRealtimeNet, type SnapIn } from "./realtimeNet";

// 더미 B형 게임: 사람마다 move.x만큼 움직이는 1차원 말
interface State {
  pos: Record<string, number>;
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
    return { pos };
  },
  isOver: () => false,
  ranking: () => [],
  encode: (s) => ({ pos: { ...s.pos } }),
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
});

describe("판 전체 예측 (M4-16, ADR-24)", () => {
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

  it("상대는 서버가 마지막으로 쓴 입력(snap.in)을 계속 누른다고 보고 지금 시점까지 진행한다", () => {
    const { net, pos } = setup();
    // 내 입력 1번을 만든 브라우저 틱(1)에서 서버가 3틱 뒤(서버 틱 4)에 썼다 → 지금 = 브라우저 틱 + 3
    net.net.send(right);
    net.tick();
    net.net.send(still);
    net.tick();
    net.receive(snap(4, { me: STEP, you: 10 }, { ack: { me: 1 }, in: { you: right } }));
    // 지금 브라우저 틱 2 → 서버 틱 5. 서버 상태(틱 4)에서 1틱: 상대는 오른쪽으로 1틱, 나는 멈춤 입력
    expect(pos("you")).toBeCloseTo(10 + STEP, 9);
    expect(pos()).toBeCloseTo(STEP, 9);
    net.tick(); // 브라우저 틱 3 → 서버 틱 6
    expect(pos("you")).toBeCloseTo(10 + 2 * STEP, 9);
  });

  it("스냅샷이 끊기면 MAX_AHEAD_TICKS 넘게 나아가지 않는다", () => {
    const { net, pos } = setup();
    net.receive(snap(1, { you: 0 }, { in: { you: right } }));
    for (let i = 0; i < 100; i++) net.tick();
    expect(pos("you")).toBeCloseTo(MAX_AHEAD_TICKS * STEP, 9);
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
 * 상대(others)는 서버 틱마다 정해진 입력을 바로 쓴다. 스냅샷에는 ack와 사람마다 마지막으로 쓴 입력(in)을 싣는다.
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
  const toServer: { at: number; seq: number; i: unknown[] }[] = [];
  const net = createRealtimeNet({
    rules: opts.rules,
    manifest,
    me: "me",
    autoTick: false,
    send: (m) => toServer.push({ at: clock + delay(), seq: m.seq, i: m.i }),
  });
  const shown: { t: number; s: S }[] = [];
  net.net.onSnapshot((s) => shown.push({ t: clock, s: opts.rules.decode(s) as S }));

  let server = opts.start as unknown;
  const truth: { t: number; s: S }[] = [];
  let queue: { seq: number; i: unknown }[] = [];
  let last = 0;
  let ack: number | undefined;
  let mine: unknown;
  let buffering = true;
  let tick = 0;
  let nextTickAt = 50;
  const toClient: { at: number; snap: SnapIn }[] = [];
  for (clock = 0; clock <= opts.until; clock += 1) {
    for (const m of toServer.filter((m) => m.at === clock)) {
      m.i.forEach((input, k) => {
        if (m.seq + k <= last) return;
        last = m.seq + k;
        queue.push({ seq: last, i: input });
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
          mine = e.i;
        } else buffering = true;
      }
      const others = opts.others?.(clock) ?? {};
      const frame: Record<string, unknown> = { ...others };
      if (input !== undefined) frame["me"] = input;
      server = opts.rules.step(server, frame, 50, null as never);
      tick += 1;
      truth.push({ t: clock, s: server as S });
      const held: Record<string, unknown> = {};
      for (const [id, i] of Object.entries({ ...others, me: mine })) if (!isIdle(i)) held[id] = i;
      toClient.push({
        at: clock + delay(),
        snap: {
          tick,
          s: opts.rules.encode(server),
          ...(ack === undefined ? {} : { ack: { me: ack } }),
          in: held,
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
  return { shown, server: server as S, serverAt };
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

describe("실제 네트워크 지연에서 상대 캐릭터 (M4-16, ADR-24)", () => {
  // 상대는 서버 기준 1000~1800ms 오른쪽, 1800~2400ms 왼쪽, 그 뒤 멈춤. 나는 가만히
  const others = (t: number) => ({
    you: t < 1000 ? still : t < 1800 ? right : t < 2400 ? left : still,
  });
  const run = (oneWay: number, rndSeed: number) =>
    simulate<State>({
      rules: rules as RealtimeRules,
      start: { pos: { me: 0, you: 0 } },
      oneWay,
      jitter: 30,
      seed: rndSeed,
      presses: [],
      others,
      until: 3000,
    });

  it.each([1, 40, 70, 120])(
    "편도 %ims: 꾸준히 움직이는 동안 상대는 서버의 지금 위치와 한 틱 이내로 보인다 (늦춰 보이지 않는다, 난수 20가지)",
    (oneWay) => {
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { shown, serverAt } = run(oneWay, rndSeed);
        // 방향을 바꾼 뒤 (왕복 + 여유)만큼 지나 다시 꾸준해진 구간
        const settled = shown.filter(
          (x) => (x.t >= 1400 && x.t < 1800) || (x.t >= 2000 + 2 * oneWay + 100 && x.t < 2400),
        );
        for (const x of settled) {
          const truth = serverAt(x.t)!.pos["you"]!;
          expect(
            Math.abs(x.s.pos["you"]! - truth),
            `난수 ${rndSeed}, ${x.t}ms`,
          ).toBeLessThanOrEqual(2 * STEP + 1e-9);
        }
      }
    },
  );

  it("상대가 방향을 바꾸면 고쳐지고, 멈춘 뒤에는 서버 위치와 같다 (편도 70ms, 난수 20가지)", () => {
    for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
      const { shown, server } = run(70, rndSeed);
      expect(shown.at(-1)!.s.pos["you"], `난수 ${rndSeed}`).toBeCloseTo(server.pos["you"]!, 9);
      // 한 번에 고쳐지는 폭은 미리 계산한 틱 수(왕복 + 줄)의 두 배를 넘지 않는다 — 씬이 CORRECTION_MS에 걸쳐 줄인다
      const jumps = shown
        .slice(1)
        .map((s, i) => Math.abs(s.s.pos["you"]! - shown[i]!.s.pos["you"]!));
      expect(Math.max(...jumps), `난수 ${rndSeed}`).toBeLessThanOrEqual(2 * MAX_AHEAD_TICKS * STEP);
    }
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
    net.receive(snap(1, { you: 0 }, { in: { you: right } }));
    net.tick();
    net.tick();
    // 예측은 상대를 앞으로 진행하지만, 확인된 상태는 서버가 보낸 틱 1 그대로다
    expect(seen.at(-1)).toEqual([{ pos: { you: 2 * STEP } }, { pos: { you: 0 } }]);
  });

  it("늦게 구독해도 확인된 상태를 같이 받는다", () => {
    const { net } = setup();
    net.receive(snap(3, { me: 1 }));
    const seen: [unknown, unknown][] = [];
    net.net.onSnapshot((s, confirmed) => seen.push([s, confirmed]));
    expect(seen).toEqual([[{ pos: { me: 1 } }, { pos: { me: 1 } }]]);
  });

  it("여의봉: 가장자리로 걷던 상대는 예측에서 떨어져도 확인된 상태에서는 살아 있다", () => {
    type Body = { id: string; x: number; y: number; outAt: number | null };
    type Poke = { startRadius: number; bodies: Body[] };
    const pokeRules = games["poke-out"].rules as unknown as RealtimeRules;
    const s0 = pokeRules.init(
      [
        { id: "me", index: 0 },
        { id: "you", index: 1 },
      ],
      { int: () => 1 } as never,
      null,
    ) as Poke;
    // 상대를 오른쪽 가장자리 바로 안쪽에 둔다 (무대 반지름 5, 타일 중심이 반지름 안인 칸까지가 무대)
    const edge: Poke = {
      ...s0,
      bodies: s0.bodies.map((b) => (b.id === "you" ? { ...b, x: 4.3, y: 0.5 } : b)),
    };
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
    net.receive({ tick: 1, s: pokeRules.encode(edge), in: { you: { move: { x: 1, y: 0 } } } });
    for (let i = 0; i < 8; i++) net.tick();
    const [predicted, confirmed] = shown.at(-1)!;
    expect(predicted.bodies.find((b) => b.id === "you")!.outAt).not.toBeNull();
    expect(confirmed.bodies.find((b) => b.id === "you")!.outAt).toBeNull();
  });
});
