// M4-3·M4-4: 내 캐릭터 예측과 입력 전송 (ARCHITECTURE §7, SPEC Q54)
import type { GameManifest, RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createRealtimeNet } from "./realtimeNet";

// 더미 B형 게임: move.x만큼 움직이는 1차원 말. predict는 "나"만 움직인다
interface State {
  pos: Record<string, number>;
}
type Input = { move?: { x: number } };
const SPEED = 10; // 단위/초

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
  predict: (state, me, input, dtMs) => ({
    pos: {
      ...state.pos,
      [me]: (state.pos[me] ?? 0) + ((input?.move?.x ?? 0) * SPEED * dtMs) / 1000,
    },
  }),
};

const manifest = { id: "dummy", tickRate: 20 } as unknown as GameManifest;
const DELAY = 100;

function setup({ predict = true } = {}) {
  let clock = 1000;
  const sent: { seq: number; i: unknown }[] = [];
  const got: State[] = [];
  const net = createRealtimeNet({
    rules: predict ? rules : { ...rules, predict: undefined },
    manifest,
    me: "me",
    send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
    now: () => clock,
    autoFlushMs: null, // 타이머 대신 직접 flush
    renderDelayMs: DELAY,
  });
  net.net.onSnapshot((s) => got.push(s as State));
  return {
    net,
    sent,
    got,
    at: (t: number) => {
      clock = t;
    },
    now: () => clock,
  };
}

/** 서버가 t에 보낸 스냅샷. 지연 LAG 뒤에 도착한다 */
const snap = (pos: Record<string, number>) => ({ pos });

describe("입력 전송 (M4-4)", () => {
  it("정지 상태에서는 메시지가 0건이다 (씬이 프레임마다 보내도 바뀐 게 없으면 안 나간다)", () => {
    const { net, sent } = setup();
    net.net.send({ move: { x: 0 } }); // 라운드 시작 때 한 번 (지금 입력 알리기)
    sent.length = 0;
    for (let frame = 0; frame < 60; frame++) net.net.send({ move: { x: 0 } });
    expect(sent).toEqual([]);
  });

  it("값이 바뀔 때만 보내고 seq가 1씩 는다", () => {
    const { net, sent } = setup();
    net.net.send({ move: { x: 1 } });
    net.net.send({ move: { x: 1 } });
    net.net.send({ move: { x: 0 } });
    net.net.send({ move: { x: 0 } });
    net.net.send({ move: { x: 1 } });
    expect(sent.map((m) => m.seq)).toEqual([1, 2, 3]);
    expect(sent.map((m) => m.i)).toEqual([
      { move: { x: 1 } },
      { move: { x: 0 } },
      { move: { x: 1 } },
    ]);
  });
});

describe("예측 (M4-3)", () => {
  it("왕복 150ms에서도 내 캐릭터는 입력 즉시 움직인다", () => {
    const { net, got, at } = setup();
    // 서버가 1000에 만든 스냅샷이 150ms 지연으로 1150에 도착
    at(1150);
    net.receive(1, snap({ me: 0, other: 0 }));
    // 1200에 오른쪽으로 누르기 시작
    at(1200);
    net.net.send({ move: { x: 1 } });
    // 렌더 지연(100ms)이 지나 1250에 씬으로 나간다: 입력 뒤 50ms만큼 이미 움직여 있어야 한다
    at(1250);
    net.flush();
    expect(got).toHaveLength(1);
    expect(got[0]!.pos["me"]).toBeCloseTo((SPEED * 50) / 1000, 9);
    expect(got[0]!.pos["other"]).toBe(0); // 남은 서버가 보낸 그대로
  });

  it("서버 스냅샷이 권위다: 예측은 서버 값 위에서 다시 계산된다", () => {
    const { net, got, at } = setup();
    at(1000);
    net.net.send({ move: { x: 1 } });
    at(1100);
    net.receive(1, snap({ me: 5 })); // 서버는 내가 5에 있다고 한다
    at(1200);
    net.flush();
    // 5 + (스냅샷 시각 1100 이후 100ms 동안의 이동)
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(5 + (SPEED * 100) / 1000, 9);
  });

  it("predict가 없는 게임은 서버 상태를 그대로 그린다", () => {
    const { net, got, at } = setup({ predict: false });
    at(1000);
    net.net.send({ move: { x: 1 } });
    net.receive(1, snap({ me: 5 }));
    at(1200);
    net.flush();
    expect(got.at(-1)!.pos["me"]).toBe(5);
  });

  it("스냅샷 도착이 들쭉날쭉해도 내 캐릭터는 일정한 속도로 그려진다 (방에서 달리기가 멈칫·튀던 문제)", () => {
    const { net, got, at } = setup();
    // 1000부터 오른쪽으로 누른 채. 서버는 1000 + 50×tick에 그때까지 움직인 위치를 만들어 보내고,
    // 전달은 0~40ms씩 들쭉날쭉 늦는다
    at(1000);
    net.net.send({ move: { x: 1 } });
    const jitter = [0, 30, 5, 40, 10, 35, 0, 25, 15, 40, 5, 20, 0, 35, 10, 30, 0, 40, 20, 5];
    const arrivals = jitter.map((j, tick) => ({ tick, at: 1000 + 50 * tick + j }));
    /** flush 때마다 씬에 마지막으로 나간 내 위치와 그 시각 (한 flush에 여러 개가 나갈 수 있다) */
    const shown: { t: number; me: number }[] = [];
    for (let t = 1000; t <= 2100; t += 25) {
      for (const a of arrivals.filter((x) => x.at <= t && x.at > t - 25)) {
        at(a.at); // 받은 시각
        net.receive(a.tick, snap({ me: (SPEED * 50 * a.tick) / 1000 }));
      }
      at(t);
      const before = got.length;
      net.flush();
      if (got.length > before) shown.push({ t, me: got.at(-1)!.pos["me"]! });
    }
    // 씬에 나간 내 위치 = 지금까지 누른 시간만큼 (서버 값 + 그 뒤 입력 재적용). 도착 흔들림이 섞이지 않는다
    const errors = shown.map(({ t, me }) => Math.abs(me - (SPEED * (t - 1000)) / 1000));
    expect(shown.length).toBeGreaterThan(10);
    expect(Math.max(...errors)).toBeLessThan(1e-9);
  });

  it("키를 떼면 예측도 멈춘다", () => {
    const { net, got, at } = setup();
    at(1000);
    net.net.send({ move: { x: 1 } });
    at(1050);
    net.net.send({ move: { x: 0 } });
    at(1100);
    net.receive(1, snap({ me: 0.5 }));
    at(1200);
    net.flush();
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(0.5, 9);
  });

  it("구독하면 마지막으로 내보낸 스냅샷을 바로 받는다 (씬이 늦게 붙어도 빈 화면이 아니다)", () => {
    const { net, at } = setup();
    at(1000);
    net.receive(1, snap({ me: 3 }));
    at(1100);
    net.flush();
    const late: unknown[] = [];
    net.net.onSnapshot((s) => late.push(s));
    expect(late).toHaveLength(1);
    expect(net.lastSnapshot()).toEqual({ pos: { me: 3 } });
  });

  it("dispose 뒤에는 씬으로 아무것도 보내지 않는다", () => {
    const { net, got, at } = setup();
    at(1000);
    net.receive(1, snap({ me: 1 }));
    net.dispose();
    at(1200);
    net.flush();
    expect(got).toHaveLength(0);
  });
});

describe("늦게 도착한 입력 보정 (ADR-22): 실제 네트워크 지연에서 방향 전환", () => {
  // 보정 훅이 있는 더미 (틱당 SPEED×dt만큼). 서버 쪽 규칙은 room/realtimeRound.ts와 같게 흉내 낸다
  const comp: RealtimeRules<unknown, State, Input> = {
    ...rules,
    compensate: (state, me, before, after, dtMs) => ({
      pos: {
        ...state.pos,
        [me]:
          (state.pos[me] ?? 0) +
          (((after?.move?.x ?? 0) - (before?.move?.x ?? 0)) * SPEED * dtMs) / 1000,
      },
    }),
  };
  const MAX_LATE = 3;

  /** 편도 지연 oneWay로 서버·브라우저를 함께 돌리고, 씬에 나간 내 위치를 시각 순으로 돌려준다 */
  function run(oneWay: number, withComp: boolean, jitter = 0, rndSeed = 7) {
    const r = withComp ? comp : rules;
    let clock = 0;
    const toServer: { at: number; seq: number; i: Input; tick?: number }[] = [];
    const net = createRealtimeNet({
      rules: r,
      manifest,
      me: "me",
      now: () => clock,
      autoFlushMs: null,
      renderDelayMs: DELAY,
      send: (m) => toServer.push({ at: clock + oneWay, seq: m.seq, i: m.i as Input, tick: m.tick }),
    });
    const shown: { t: number; x: number }[] = [];
    net.net.onSnapshot((s) => shown.push({ t: clock, x: (s as State).pos["me"] ?? 0 }));
    // 서버 흉내 (room/realtimeRound.ts와 같은 규칙): 틱마다 최신 입력으로 한 틱. 입력은 적어 온 첫 틱부터 —
    // 지나간 틱이면 되감아 맞추고, 아직 오지 않은 틱이면 기다렸다 쓴다. ack는 반영한 입력.
    // 서버 타이머는 틱마다 0~jitter/15ms씩 늦고(흔들림 30이면 평균 1ms), 스냅샷 전달은 0~jitter ms 흔들린다
    let server: State = { pos: { me: 0 } };
    let latest: Input = {};
    let from = 0;
    let ack = 0;
    let tick = 0;
    let nextTickAt = 50;
    let seed = rndSeed;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const queued: { seq: number; i: Input; from: number }[] = [];
    const apply = (seq: number, i: Input, late: number) => {
      if (withComp && r.compensate && late > 0) {
        server = r.compensate(server, "me", latest, i, late * 50);
      }
      latest = i;
      ack = seq;
    };
    const toClient: { at: number; tick: number; s: State; ack: number }[] = [];
    for (clock = 0; clock <= 2500; clock += 1) {
      for (const m of toServer.filter((m) => m.at === clock)) {
        const next = tick + 1;
        const f = !withComp
          ? next
          : Math.min(next + MAX_LATE, Math.max(m.tick ?? next, next - MAX_LATE, from));
        from = f;
        if (f > next) queued.push({ seq: m.seq, i: m.i, from: f });
        else apply(m.seq, m.i, next - f);
      }
      if (clock === nextTickAt) {
        while (queued.length > 0 && queued[0]!.from <= tick + 1) {
          const e = queued.shift()!;
          apply(e.seq, e.i, 0);
        }
        server = r.step(server, { me: latest }, 50, null as never);
        tick += 1;
        const at = clock + oneWay + Math.round(rnd() * jitter);
        toClient.push({ at, tick, s: { pos: { ...server.pos } }, ack });
        nextTickAt += 50 + Math.round((rnd() * jitter) / 15);
      }
      for (const p of toClient.filter((p) => p.at === clock)) {
        net.receive(p.tick, p.s, withComp ? { me: p.ack } : undefined);
      }
      for (const [t, i] of presses) if (clock === t) net.net.send(i);
      if (clock % 25 === 0) net.flush();
    }
    return { shown, server };
  }

  /** 오른쪽으로 톡 친 뒤 다시 눌러 달리다가(2연타) 왼쪽으로 꺾고 멈춘다 */
  const presses: [number, Input][] = [
    [1005, { move: { x: 1 } }],
    [1085, {}],
    [1145, { move: { x: 1 } }],
    [1610, { move: { x: -1 } }],
    [2010, { move: { x: 0 } }],
  ];

  /** 오른쪽 구간(꺾기 전)엔 뒤로, 왼쪽 구간(꺾고 조금 뒤 ~ 멈추기 전)엔 앞으로 가는 걸음이 없다 */
  const backtracks = (shown: { t: number; x: number }[]) =>
    shown.slice(1).filter((s, i) => {
      const d = s.x - shown[i]!.x;
      return s.t < 1610 ? d < -1e-9 : s.t >= 1700 && s.t < 2010 ? d > 1e-9 : false;
    }).length;

  it.each([1, 40, 70])(
    "편도 %ims·흔들림 30ms(서버 타이머도 밀림)에서도 앞뒤로 덜컥거리지 않고, 멈춘 뒤 서버 위치와 같다 (난수 20가지)",
    (oneWay) => {
      for (let rndSeed = 1; rndSeed <= 20; rndSeed++) {
        const { shown, server } = run(oneWay, true, 30, rndSeed);
        expect(backtracks(shown), `난수 ${rndSeed}`).toBe(0);
        expect(shown.at(-1)!.x, `난수 ${rndSeed}`).toBeCloseTo(server.pos["me"]!, 9);
      }
    },
  );

  /** 왼쪽으로 꺾은 뒤 오른쪽으로 더 간 거리 (꺾은 순간 이후 최댓값 - 꺾은 순간 위치) */
  const overshoot = (shown: { t: number; x: number }[]) => {
    const after = shown.filter((s) => s.t >= 1610);
    return Math.max(...after.map((s) => s.x)) - after[0]!.x;
  };

  it("왕복 140ms에서 방향을 바꿔도 이전 방향으로 더 가지 않고, 멈춘 뒤 서버 위치와 같다", () => {
    const { shown, server } = run(70, true);
    expect(overshoot(shown)).toBeLessThan(1e-9);
    // 튀지도 않는다: 씬에 나가는 위치는 한 번에 한 틱 이동량을 넘지 않는다
    const steps = shown.slice(1).map((s, i) => Math.abs(s.x - shown[i]!.x));
    expect(Math.max(...steps)).toBeLessThanOrEqual((SPEED * 50) / 1000 + 1e-9);
    expect(shown.at(-1)!.x).toBeCloseTo(server.pos["me"]!, 9);
  });

  it("보정이 없으면 왕복 지연만큼 이전 방향으로 더 간다 (고치기 전 모습)", () => {
    const { shown } = run(70, false);
    expect(overshoot(shown)).toBeGreaterThan(0.2);
  });
});
