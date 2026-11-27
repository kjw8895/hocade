// M4-3·M4-4·M4-15: 내 캐릭터 예측과 입력 전송 (ARCHITECTURE §7, SPEC Q54, ADR-23)
// 입력은 틱마다 하나씩 만들어 2개씩 묶어 보내고, 예측은 스냅샷 ack 이후의 내 입력을 한 틱씩 다시 적용한다
import { INPUT_BATCH, JITTER_TARGET, MAX_QUEUE } from "@hocade/shared";
import type { GameManifest, RealtimeRules } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createRealtimeNet } from "./realtimeNet";

// 더미 B형 게임: move.x만큼 움직이는 1차원 말. predict는 "나"만 움직인다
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
  predict: (state, me, input, dtMs) => ({
    pos: {
      ...state.pos,
      [me]: (state.pos[me] ?? 0) + ((input?.move?.x ?? 0) * SPEED * dtMs) / 1000,
    },
  }),
};

const manifest = { id: "dummy", tickRate: 20 } as unknown as GameManifest;
const DELAY = 100;
const right = { move: { x: 1 } };
const left = { move: { x: -1 } };
const still = { move: { x: 0 } };

function setup({ predict = true } = {}) {
  let clock = 1000;
  const sent: { seq: number; i: unknown[] }[] = [];
  const got: State[] = [];
  const net = createRealtimeNet({
    rules: predict ? rules : { ...rules, predict: undefined },
    manifest,
    me: "me",
    send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
    now: () => clock,
    autoFlushMs: null, // 타이머 대신 flush·tick을 직접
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
  };
}

const snap = (pos: Record<string, number>) => ({ pos });

describe("입력 전송 (ADR-23)", () => {
  it("움직이는 동안 틱마다 입력 하나, INPUT_BATCH개씩 묶어 보낸다 (번호는 첫 입력의 seq)", () => {
    const { net, sent } = setup();
    expect(INPUT_BATCH).toBe(2);
    net.net.send(right);
    for (let i = 0; i < 4; i++) net.tick();
    expect(sent).toEqual([
      { seq: 1, i: [right, right] },
      { seq: 3, i: [right, right] },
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
    // 움직인 1틱 + 멈춘 첫 틱을 묶어서, 그 뒤로는 0건
    expect(sent).toEqual([{ seq: 1, i: [right, still] }]);
  });

  it("틱 사이에 눌렀다 뗀 버튼도 그 틱 입력에 담는다 (짧은 탭이 씹히지 않게)", () => {
    const { net, sent } = setup();
    net.net.send({ action1: true });
    net.net.send({ action1: false });
    net.tick();
    net.tick();
    expect(sent[0]!.i[0]).toEqual({ action1: true });
    expect(sent[0]!.i[1]).toEqual({ action1: false });
  });
});

describe("예측: 스냅샷 ack 이후 내 입력을 한 틱씩 (M4-3)", () => {
  it("서버가 아직 안 쓴 내 입력을 서버 상태 위에 다시 적용한다", () => {
    const { net, got, at } = setup();
    net.net.send(right);
    net.tick(); // seq 1
    net.tick(); // seq 2
    net.tick(); // seq 3
    // 서버는 1번까지 썼다 (ack 1): 5 + 2·3번 = 5 + 2틱
    at(1000);
    net.receive(1, snap({ me: 5 }), { me: 1 });
    at(1100);
    net.flush();
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(5 + 2 * STEP, 9);
  });

  it("입력 틱마다 바로 움직인다 (스냅샷을 기다리지 않는다)", () => {
    const { net, got, at } = setup();
    at(1000);
    net.receive(1, snap({ me: 0 }), {});
    at(1100);
    net.flush();
    net.net.send(right);
    net.tick();
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(STEP, 9);
    net.tick();
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(2 * STEP, 9);
  });

  it("서버가 쓴 입력은 들고 있지 않는다 (ack 이후만 다시 적용)", () => {
    const { net, got, at } = setup();
    net.net.send(right);
    net.tick();
    net.tick();
    at(1000);
    net.receive(1, snap({ me: 2 * STEP }), { me: 2 }); // 둘 다 썼다
    at(1100);
    net.flush();
    expect(got.at(-1)!.pos["me"]).toBeCloseTo(2 * STEP, 9);
  });

  it("predict가 없는 게임은 서버 상태를 그대로 그린다", () => {
    const { net, got, at } = setup({ predict: false });
    net.net.send(right);
    net.tick();
    at(1000);
    net.receive(1, snap({ me: 5 }), {});
    at(1200);
    net.flush();
    expect(got.at(-1)!.pos["me"]).toBe(5);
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
    net.tick();
    expect(got).toHaveLength(0);
  });
});

describe("실제 네트워크 지연에서 방향 전환 (M4-15, ADR-23)", () => {
  /**
   * 편도 oneWay·흔들림 jitter로 서버와 브라우저를 함께 돌린다. 서버는 room/realtimeRound.ts와 같은 규칙:
   * 사람마다 줄에 쌓아 틱마다 하나씩 쓰고, 마르면 JITTER_TARGET개가 쌓일 때까지 기다리고, MAX_QUEUE를 넘으면 오래된 것을 버린다.
   * 서버 타이머는 틱마다 0~jitter/15ms씩 늦고, 메시지 전달은 0~jitter ms 흔들린다 (양방향)
   */
  function run(oneWay: number, jitter: number, rndSeed: number) {
    let clock = 0;
    let seed = rndSeed;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const toServer: { at: number; seq: number; i: Input[] }[] = [];
    const net = createRealtimeNet({
      rules,
      manifest,
      me: "me",
      now: () => clock,
      autoFlushMs: null,
      renderDelayMs: DELAY,
      send: (m) =>
        toServer.push({
          at: clock + oneWay + Math.round(rnd() * jitter),
          seq: m.seq,
          i: m.i as Input[],
        }),
    });
    const shown: { t: number; x: number }[] = [];
    net.net.onSnapshot((s) => shown.push({ t: clock, x: (s as State).pos["me"] ?? 0 }));

    let server: State = { pos: { me: 0 } };
    let queue: { seq: number; i: Input }[] = [];
    let last = 0;
    let ack: number | undefined;
    let buffering = true;
    let tick = 0;
    let nextTickAt = 50;
    const toClient: { at: number; tick: number; s: State; ack?: number }[] = [];
    const presses: [number, Input][] = [
      [1005, right], // 톡
      [1085, still],
      [1145, right], // 다시 눌러 달리기
      [1610, left], // 꺾고
      [2010, still], // 멈춤
    ];
    for (clock = 0; clock <= 3000; clock += 1) {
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
        let input: Input | undefined;
        if (!buffering) {
          const e = queue.shift();
          if (e) {
            input = e.i;
            ack = e.seq;
          } else buffering = true;
        }
        server = rules.step(server, input ? { me: input } : {}, 50, null as never);
        tick += 1;
        toClient.push({
          at: clock + oneWay + Math.round(rnd() * jitter),
          tick,
          s: { pos: { ...server.pos } },
          ack,
        });
        nextTickAt += 50 + Math.round((rnd() * jitter) / 15);
      }
      for (const p of toClient.filter((p) => p.at === clock)) {
        net.receive(p.tick, p.s, p.ack === undefined ? {} : { me: p.ack });
      }
      for (const [t, i] of presses) if (clock === t) net.net.send(i);
      if (clock % 50 === 0) net.tick(); // 브라우저 틱 (서버와 따로 돈다)
      if (clock % 25 === 0) net.flush();
    }
    return { shown, server };
  }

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
        const { shown, server } = run(oneWay, 30, rndSeed);
        expect(backtracks(shown), `난수 ${rndSeed}`).toBe(0);
        expect(shown.at(-1)!.x, `난수 ${rndSeed}`).toBeCloseTo(server.pos["me"]!, 9);
      }
    },
  );

  it("꺾은 뒤 이전 방향으로 더 가지 않고, 한 번에 한 틱 넘게 튀지 않는다 (편도 70ms)", () => {
    const { shown } = run(70, 30, 3);
    const after = shown.filter((s) => s.t >= 1610);
    expect(Math.max(...after.map((s) => s.x)) - after[0]!.x).toBeLessThan(1e-9);
    const steps = shown.slice(1).map((s, i) => Math.abs(s.x - shown[i]!.x));
    expect(Math.max(...steps)).toBeLessThanOrEqual(STEP + 1e-9);
  });
});
