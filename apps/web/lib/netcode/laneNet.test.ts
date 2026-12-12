// M5-30·M5-52: 각자 진행형 연결 (ADR-31·ADR-35) — 첫 스냅샷 뒤부터 걸음 시계를 따라 걸음마다 입력 하나(60Hz),
// 메시지는 3걸음씩 묶어(20Hz) 보낸다. 내 몸은 서버 몸 + ack 이후 입력이라 지연·흔들림이 있어도 한 번도 고쳐지지 않는다
import {
  INPUT_MAX_PER_MESSAGE,
  laneTiming,
  type GameManifest,
  type LaneFrame,
  type LaneRules,
  type LaneSnapshot,
} from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { LANE_DRAW, createLaneNet } from "./laneNet";
import fixture from "./fixtures/lane-jitter-2026-12-03.json";
import { type SnapIn } from "./realtimeNet";

// 더미: 1차원 오르기. move.y < 0(위)이면 걸음마다 1 오른다. 높이 GOAL이면 끝
interface Body {
  y: number;
  n: number;
}
const GOAL = 100000;
const rules: LaneRules<unknown, null, Body, { move?: { y: number } }> = {
  config: () => ({}),
  world: () => null,
  start: () => ({ y: 0, n: 0 }),
  step: (_w, b, i) => ({ y: b.y + ((i?.move?.y ?? 0) < 0 ? 1 : 0), n: b.n + 1 }),
  finished: (_w, b) => b.y >= GOAL,
  ranking: () => [],
  encode: (b) => ({ ...b }),
  decode: (d) => d as Body,
};
// 인내의 계단과 같은 60Hz 걸음, 20Hz 스냅샷
const manifest = {
  id: "dummy",
  tickRate: 60,
  snapshotRate: 20,
  durationSec: 60,
} as unknown as GameManifest;
const T = laneTiming(manifest);
const STEP = T.stepMs;
/** 걸음 k가 시계상 막 지난 시각 (부동소수 경계를 피해 0.1ms 뒤) */
const atStep = (k: number) => k * STEP + 0.1;
const up = { move: { x: 0, y: -1 } };
const still = { move: { x: 0, y: 0 } };

function setup() {
  /** 가짜 시계 (ms). 시계를 움직이지 않으면 tick해도 걷지 않는다 */
  const clock = { ms: 0 };
  const sent: { seq: number; i: unknown[] }[] = [];
  const got: { s: LaneSnapshot; past?: LaneSnapshot }[] = [];
  const net = createLaneNet({
    rules: rules as LaneRules,
    manifest,
    me: "me",
    seed: 1,
    difficulty: "normal",
    send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
    autoTick: false,
    now: () => clock.ms,
  });
  net.net.onSnapshot((s, _c, past) =>
    got.push({ s: s as LaneSnapshot, past: past as LaneSnapshot | undefined }),
  );
  const mine = () => got.at(-1)!.s.bodies.me as Body;
  const frame = () => net.net.frame!() as LaneFrame;
  return { net, sent, got, mine, clock, frame };
}
const snap = (tick: number, bodies: Record<string, Body>, ack: Record<string, number> = {}) =>
  ({ tick, s: { bodies }, ack }) satisfies SnapIn;

describe("걸음 시계 (SPEC M5-52)", () => {
  it("값: 60Hz 걸음, 20Hz 스냅샷 → 메시지 하나에 3걸음, 앞섬 30걸음·뒤처짐 60걸음·닿음 검증 30걸음", () => {
    expect(T).toEqual({
      stepMs: 1000 / 60,
      snapMs: 50,
      stepsPerMessage: 3,
      maxSteps: 3600,
      aheadSteps: 30,
      behindSteps: 60,
      touchSteps: 30,
    });
  });

  it("첫 스냅샷 전에는 걷지 않는다", () => {
    const { net, sent, clock } = setup();
    net.net.send(up);
    clock.ms = 1000;
    net.tick();
    expect(sent).toEqual([]);
  });

  it("시계가 지난 걸음만큼만 걷는다: 같은 시각에 여러 번 불러도 더 걷지 않는다", () => {
    const { net, mine, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = atStep(2);
    net.tick();
    net.tick();
    net.net.frame!();
    expect(mine()).toEqual({ y: 2, n: 2 });
  });
});

describe("입력 전송", () => {
  it("가만히 있어도 걸음마다 입력을 만들고, 3걸음씩 묶어 보낸다", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    const inputs = [still, up, up, up, still, still, up];
    inputs.forEach((input, k) => {
      net.net.send(input);
      clock.ms = atStep(k + 1);
      net.tick();
    });
    // 7번째 걸음은 아직 묶음이 차지 않아 보내지 않았다
    expect(sent).toEqual([
      { seq: 1, i: [still, up, up] },
      { seq: 4, i: [up, still, still] },
    ]);
  });

  it("끝나면 덜 찬 묶음도 바로 보내고, 그 뒤로는 보내지 않는다", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: GOAL - 1, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = atStep(1);
    net.tick();
    clock.ms = atStep(5);
    net.tick();
    expect(sent).toEqual([{ seq: 1, i: [up] }]);
  });
});

describe("프레임이 늦게 올 때 (느린 기기, 부하)", () => {
  it(`밀린 걸음을 한꺼번에 진행해 ${INPUT_MAX_PER_MESSAGE}개씩 나눠 보낸다`, () => {
    const { net, sent, mine, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = atStep(27);
    net.tick();
    expect(sent.map((m) => [m.seq, m.i.length])).toEqual([
      [1, 12],
      [13, 12],
      [25, 3],
    ]);
    expect(mine()).toEqual({ y: 27, n: 27 });
  });

  it(`한 번에 ${T.behindSteps}걸음(1초)까지만 따라잡는다 (그보다 늦으면 서버가 채운 걸음에서 이어 간다)`, () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    clock.ms = atStep(300);
    net.tick();
    expect(sent.flatMap((m) => m.i)).toHaveLength(T.behindSteps);
    expect(sent.at(-1)!.seq + sent.at(-1)!.i.length - 1).toBe(T.behindSteps);
  });

  it("첫 스냅샷 처리가 늦었어도 다음 스냅샷의 틱으로 시계를 당겨 따라잡는다", () => {
    const { net, sent, mine, clock } = setup();
    // 화면을 불러오느라 틱 0 스냅샷을 1.5초 늦게 처리했다
    clock.ms = 1500;
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    // 바로 다음 스냅샷은 서버 틱 31: 서버는 이미 1.55초(93걸음) 흘렀다
    clock.ms = 1550.1;
    net.receive(snap(31, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    net.tick(); // 60걸음
    net.tick(); // 나머지 33걸음
    expect(sent.flatMap((m) => m.i)).toHaveLength(93);
    expect(mine()).toEqual({ y: 93, n: 93 });
  });

  it("시계는 앞으로만 당긴다: 늦게 온 스냅샷이 시계를 늦추지 않는다", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    // 틱 5 스냅샷이 1초 늦게 도착했다 (흐른 걸음 75)
    clock.ms = 1250.1;
    net.receive(snap(5, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.tick();
    net.tick();
    expect(sent.flatMap((m) => m.i)).toHaveLength(75);
  });

  it("누른 순간은 몰아 진행한 첫 걸음에만, 나머지는 지금 누르고 있는 그대로", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send({ ...still, action1: true });
    net.net.send(still); // 한 프레임 안에 눌렀다 뗐다
    clock.ms = atStep(3);
    net.tick();
    expect(sent).toEqual([{ seq: 1, i: [{ ...still, action1: true }, still, still] }]);
  });

  it("누른 순간은 걸음을 진행할 때까지 남는다 (걸음 사이에 프레임이 여러 번 와도)", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(still);
    clock.ms = atStep(1);
    net.tick(); // 걸음 1
    clock.ms = atStep(1) + 1;
    net.net.send({ ...still, action1: true });
    net.net.send(still);
    clock.ms = atStep(1) + 5; // 같은 걸음 안의 프레임: 걷지 않는다
    net.tick();
    clock.ms = atStep(3);
    net.tick();
    expect(sent).toEqual([{ seq: 1, i: [still, { ...still, action1: true }, still] }]);
  });
});

describe("그리기 (frame)", () => {
  it("내 몸은 걸음 seq−1 → seq 사이를 걸음 시계의 소수 부분으로 보간한다 (한 걸음 늦게 그림)", () => {
    const { net, clock, frame } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    const seen: { prev: number; curr: number; alpha: number }[] = [];
    for (const ms of [2.5 * STEP, 2.75 * STEP, 3.25 * STEP]) {
      clock.ms = ms;
      const me = frame().me!;
      seen.push({
        prev: (me.prev as Body).y,
        curr: (me.curr as Body).y,
        alpha: Math.round(me.alpha * 100) / 100,
      });
    }
    expect(seen).toEqual([
      { prev: 1, curr: 2, alpha: 0.5 },
      { prev: 1, curr: 2, alpha: 0.75 },
      { prev: 2, curr: 3, alpha: 0.25 },
    ]);
  });

  it("그려진 내 위치가 프레임 간격과 상관없이 시간에 비례한다 (끊김 없음)", () => {
    const { net, clock, frame } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    // 들쭉날쭉한 프레임 간격 (모바일 측정과 비슷하게 8~60ms)
    const gaps = [16, 17, 33, 8, 60, 16, 41, 16, 12, 50, 17, 16];
    clock.ms = 100;
    for (const g of gaps) {
      clock.ms += g;
      const me = frame().me!;
      const drawn = (me.prev as Body).y + ((me.curr as Body).y - (me.prev as Body).y) * me.alpha;
      // 걸음 시계보다 정확히 한 걸음 늦다
      expect(drawn).toBeCloseTo(clock.ms / STEP - 1, 6);
    }
  });
});

// SPEC M5-76 (ADR-46): 상대는 스냅샷 보낸 시각(tick)이 아니라 **걸음 번호(ack) 축**에서 그린다. 스냅샷의 상대 몸은 그 시각의
// 몸이 아니라 서버가 그때까지 받은 걸음의 몸이라, tick 축으로 보간하면 상대 업로드 흔들림이 0걸음·6걸음으로 그림에 섞였다
describe("상대 그리기 (걸음 번호 축)", () => {
  /** frame()이 그린 상대 위치 (걸음 단위. 더미 몸은 y = 걸음) */
  const drawnOther = (f: LaneFrame | undefined, id = "you"): number | undefined => {
    const o = f?.others?.[id];
    if (!o) return undefined;
    const a = (o.prev as Body).y;
    return a + ((o.curr as Body).y - a) * o.alpha;
  };

  /** 프레임마다 그린 상대 이동 (걸음). 고르면 프레임(16.7ms)마다 1걸음 */
  interface Motion {
    stall: number;
    burst: number;
  }
  const motion = (deltas: number[]): Motion => ({
    stall: deltas.filter((d) => d < 0.25).length / deltas.length,
    burst: deltas.filter((d) => d > 2).length / deltas.length,
  });

  /**
   * 받은 스냅샷 [도착 ms, tick, 상대 ack]를 그대로 넣고 60fps로 그린다. 처음 skipMs는 빼고 잰다.
   * 끝낸 뒤(ack가 더 늘지 않음)는 빼야 하므로 마지막으로 늘어난 스냅샷까지만 받는다
   */
  const replay = (snaps: [number, number, number][], skipMs = 3000): Motion => {
    const { net, clock, frame } = setup();
    const fin = snaps.at(-1)![2];
    const last = snaps.findIndex((s) => s[2] === fin);
    const used = snaps.slice(0, Math.max(2, last + 1));
    const end = used.at(-1)![0];
    const deltas: number[] = [];
    let i = 0;
    let prev: number | undefined;
    for (let ms = 0; ms <= end; ms += 1000 / 60) {
      clock.ms = ms;
      while (i < used.length && used[i]![0] <= ms) {
        const [, tick, ack] = used[i++]!;
        net.receive(
          snap(tick, { me: { y: 0, n: 0 }, you: { y: ack, n: ack } }, { me: 0, you: ack }),
        );
      }
      const y = drawnOther(frame());
      if (y === undefined) continue;
      if (ms > skipMs && prev !== undefined) deltas.push(y - prev);
      prev = y;
    }
    return motion(deltas);
  };

  /** 결정적 난수 (0~1) */
  const lcg = (seed: number) => {
    let x = seed >>> 0;
    return () => {
      x = (x * 1664525 + 1013904223) >>> 0;
      return x / 2 ** 32;
    };
  };

  /**
   * 상대는 자기 걸음 시계로 걸음마다 1씩 고르게 오르고 3걸음씩 50ms마다 보낸다. 서버는 받는 즉시 적용하고
   * 52ms마다(실측) tick = floor(흐른 시간 / 50)으로 스냅샷을 보낸다. 지연은 기본 40ms + 흔들림, 순서는 지킨다(WebSocket)
   */
  const simulate = (upJitter: number, downJitter: number, seed = 7) => {
    const rnd = lcg(seed);
    const END = 30_000;
    const ups: [number, number][] = [];
    let lastUp = 0;
    for (let m = 1; m * T.snapMs < END; m++) {
      lastUp = Math.max(lastUp, m * T.snapMs + 20 + 40 + rnd() * upJitter);
      ups.push([lastUp, m * 3]);
    }
    const snaps: [number, number, number][] = [];
    let ui = 0;
    let ack = 0;
    let lastDown = 0;
    let lastTick = -1;
    for (let t = 0; t < END; t += 52) {
      while (ui < ups.length && ups[ui]![0] <= t) ack = ups[ui++]![1];
      lastTick = Math.max(lastTick + 1, Math.floor(t / T.snapMs));
      lastDown = Math.max(lastDown, t + 40 + rnd() * downJitter);
      snaps.push([lastDown, lastTick, ack]);
    }
    return snaps;
  };

  it("상대 업로드·다운로드가 흔들려도(0~60ms, 서버 타이머 52ms) 상대가 멈췄다 튀지 않는다", () => {
    for (const seed of [1, 2, 3]) {
      const m = replay(simulate(60, 60, seed));
      expect(m.stall).toBeLessThan(0.02);
      expect(m.burst).toBeLessThan(0.02);
    }
  });

  // 2026-12-03 staging 실측 기록 재생 (fixtures). before는 M5-76 전 laneNet(tick 축 보간)으로 같은 기록을 잰 멈춤 비율.
  // 상대(사람)는 1/3 이하로, 원래 고르게 오던 경우(측정봇)도 0.5%p 넘게 나빠지지 않아야 한다
  const BEFORE: Record<string, { person: number; bot: number }> = {
    "PC 라운드 1 (maze)": { person: 0.071, bot: 0.117 },
    "PC 라운드 2 (patience-stairs)": { person: 0.039, bot: 0.014 },
    "모바일 라운드 1 (maze)": { person: 0.097, bot: 0.066 },
    "모바일 라운드 2 (patience-stairs)": { person: 0.139, bot: 0.031 },
    "모바일 라운드 3 (patience-stairs)": { person: 0.066, bot: 0.016 },
  };
  /** [도착 ms, tick, 상대 ack, 측정봇 ack] */
  const rounds = fixture.rounds as { name: string; snaps: [number, number, number, number][] }[];
  for (const r of rounds) {
    it(`실측 재생 ${r.name}: 상대 멈춤이 이전의 1/3 이하, 고르게 오던 경우도 나빠지지 않는다`, () => {
      const before = BEFORE[r.name]!;
      const person = replay(r.snaps.map(([at, tick, ack]) => [at + 500, tick, ack]));
      const bot = replay(r.snaps.map(([at, tick, , ack]) => [at + 500, tick, ack]));
      expect(person.stall).toBeLessThanOrEqual(before.person / 3);
      expect(bot.stall).toBeLessThanOrEqual(before.bot + 0.005);
    });
  }

  /** 상대가 걸음마다 1씩 오르고 스냅샷이 50ms마다 고르게 온다 (지연 0). 스냅샷 사이에는 60fps로 그린다 */
  const steady = (untilMs: number) => {
    const t = setup();
    for (let tick = 0; tick * T.snapMs <= untilMs; tick++) {
      t.clock.ms = tick * T.snapMs;
      const ack = tick * 3;
      t.net.receive(
        snap(tick, { me: { y: 0, n: 0 }, you: { y: ack, n: ack } }, { me: 0, you: ack }),
      );
      for (let ms = t.clock.ms; ms < Math.min((tick + 1) * T.snapMs, untilMs); ms += 1000 / 60) {
        t.clock.ms = ms;
        t.frame();
      }
    }
    t.clock.ms = untilMs;
    return t;
  };

  it("재생 걸음 = 걸음 시계 − D, 앞뒤 기록 사이를 걸음 번호 비율로 보간한다", () => {
    const { net, frame, clock } = steady(10_000);
    const f = frame();
    const o = f.others!.you!;
    const d = net.delays().you!;
    const at = clock.ms / STEP - d / STEP;
    expect(drawnOther(f)).toBeCloseTo(at, 3);
    // 기록은 3걸음 간격 → 앞뒤 몸은 3걸음 차이, 비율은 재생 걸음의 위치
    expect((o.curr as Body).y - (o.prev as Body).y).toBe(3);
  });

  it(`흔들림이 없으면 D는 하한(${LANE_DRAW.minMs}ms) 근처로 줄어든다`, () => {
    const { net, frame } = steady(20_000);
    frame();
    const d = net.delays().you!;
    expect(d).toBeGreaterThanOrEqual(LANE_DRAW.minMs);
    expect(d).toBeLessThan(LANE_DRAW.startMs);
  });

  it("받은 최신 걸음을 넘으면 그 몸에서 멈춘다 (외삽하지 않는다)", () => {
    const { frame, clock } = steady(5000);
    clock.ms += 3000; // 3초 동안 스냅샷이 안 옴
    const o = frame().others!.you!;
    expect(o.prev).toEqual(o.curr);
    expect((o.curr as Body).y).toBe(Math.floor(5000 / T.snapMs) * 3);
  });

  it(`D는 재생 속도로만 바뀌고(늘릴 때 ${1 - LANE_DRAW.rateUp}배, 줄일 때 ${1 + LANE_DRAW.rateDown}배까지) 상한(1초)을 넘지 않는다`, () => {
    const { net, frame, clock } = steady(5000);
    frame();
    let d = net.delays().you!;
    let at = clock.ms;
    let most = d;
    // 스냅샷이 2초 멈췄다가 몰려 온 뒤 다시 고르게 온다 → D가 늘었다가 다시 줄어든다
    let sent = Math.floor(5000 / T.snapMs);
    for (let k = 0; k < 1200; k++) {
      clock.ms += 1000 / 60;
      if (k >= 120) {
        for (; (sent + 1) * T.snapMs <= clock.ms; sent++) {
          const ack = (sent + 1) * 3;
          net.receive(
            snap(sent + 1, { me: { y: 0, n: 0 }, you: { y: ack, n: ack } }, { me: 0, you: ack }),
          );
        }
      }
      frame();
      const next = net.delays().you!;
      const dt = clock.ms - at;
      expect(next - d).toBeLessThanOrEqual(dt * LANE_DRAW.rateUp + 1e-9);
      expect(d - next).toBeLessThanOrEqual(dt * LANE_DRAW.rateDown + 1e-9);
      expect(next).toBeLessThanOrEqual(T.behindSteps * STEP + 1e-9);
      d = next;
      at = clock.ms;
      most = Math.max(most, d);
    }
    // 멈춘 2초 동안 늘었다가(재생 0.9배로 약 200ms) 다시 줄어든다
    expect(most).toBeGreaterThan(300);
    expect(d).toBeLessThan(most);
  });

  it("결승 표시는 재생 걸음이 결승 걸음을 지난 뒤에 켠다", () => {
    const { net, frame, clock } = steady(5000);
    const tick = Math.floor(5000 / T.snapMs) + 1;
    const fin = tick * 3;
    clock.ms = tick * T.snapMs;
    net.receive({
      tick,
      s: { bodies: { me: { y: 0, n: 0 }, you: { y: fin, n: fin } }, done: { you: fin } },
      ack: { me: 0, you: fin },
    });
    expect(frame().others!.you!.done).toBe(false);
    clock.ms += 1500;
    expect(frame().others!.you!.done).toBe(true);
  });
});

describe("내 몸 예측", () => {
  it("서버 몸 + ack 이후 입력", () => {
    const { net, mine, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = atStep(5);
    net.tick();
    expect(mine()).toEqual({ y: 5, n: 5 });
    // 서버가 2걸음까지 썼다
    net.receive(snap(1, { me: { y: 2, n: 2 } }, { me: 2 }));
    expect(mine()).toEqual({ y: 5, n: 5 });
  });

  it("서버가 뒤처진 나를 입력 없음으로 채웠으면(ack가 내 번호보다 앞섬) 서버 걸음에서 이어 간다", () => {
    const { net, sent, mine, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = atStep(1);
    net.tick(); // seq 1 (아직 묶음이 차지 않아 보내지 않음)
    net.receive(snap(3, { me: { y: 0, n: 10 } }, { me: 10 }));
    expect(mine()).toEqual({ y: 0, n: 10 });
    // 채웠다는 것은 서버가 적어도 10 + behindSteps(=70)걸음 흘렀다는 뜻: 11번부터 70번까지 따라잡는다
    net.tick();
    expect(sent.filter((m) => m.seq > 10).flatMap((m) => m.i)).toHaveLength(60);
    expect(sent.at(-1)!.seq + sent.at(-1)!.i.length - 1).toBe(70);
    expect(mine()).toEqual({ y: 60, n: 70 });
  });

  // 서버 흉내: 받은 입력을 번호 순서대로 바로 쓰고(laneRound와 같다) 50ms마다 스냅샷을 보낸다.
  // 네트워크 지연은 0~400ms로 흔들리고 순서는 지킨다 (WebSocket)
  const simulate = (frameGap: () => number, seed: number) => {
    const { net, sent, mine, clock } = setup();
    let rand = seed;
    const next = () => {
      rand = (rand * 1103515245 + 12345) % 2 ** 31;
      return rand;
    };
    let server: Body = { y: 0, n: 0 };
    let applied = 0;
    let delivered = 0;
    const toServer: { at: number; msg: { seq: number; i: unknown[] } }[] = [];
    const toClient: { at: number; snap: SnapIn }[] = [];
    let upAt = 0;
    let downAt = 0;
    let serverTick = 0;
    let corrections = 0;
    let maxBehind = 0;
    net.receive(snap(0, { me: server }, { me: 0 }));
    const END = 15000;
    while (clock.ms < END) {
      clock.ms += frameGap();
      net.net.send(Math.floor(clock.ms / 350) % 2 === 0 ? up : still);
      net.net.frame!();
      for (const m of sent.slice(delivered)) {
        upAt = Math.max(upAt, clock.ms + (next() % 400));
        toServer.push({ at: upAt, msg: m });
      }
      delivered = sent.length;
      // 서버 틱
      while ((serverTick + 1) * T.snapMs <= clock.ms) {
        serverTick += 1;
        const now = serverTick * T.snapMs;
        for (const x of toServer.filter((y) => y.at <= now)) {
          for (const i of x.msg.i) server = rules.step(null, server, i as never, STEP);
          applied = x.msg.seq + x.msg.i.length - 1;
        }
        toServer.splice(0, toServer.length, ...toServer.filter((y) => y.at > now));
        downAt = Math.max(downAt, now + (next() % 400));
        toClient.push({ at: downAt, snap: snap(serverTick, { me: server }, { me: applied }) });
      }
      for (const x of toClient.filter((y) => y.at <= clock.ms)) {
        const before = JSON.stringify(mine());
        net.receive(x.snap);
        // 스냅샷을 받아도 내 몸이 바뀌지 않는다 (고쳐짐 없음)
        if (JSON.stringify(mine()) !== before) corrections++;
      }
      toClient.splice(0, toClient.length, ...toClient.filter((y) => y.at > clock.ms));
      maxBehind = Math.max(maxBehind, clock.ms / STEP - mine().n);
    }
    return { corrections, maxBehind, steps: mine().n };
  };

  it("프레임이 고르면(60fps): 지연이 흔들려도 내 몸이 한 번도 고쳐지지 않는다", () => {
    const r = simulate(() => 1000 / 60, 7);
    expect(r.corrections).toBe(0);
    expect(r.maxBehind).toBeLessThan(2);
    expect(r.steps).toBeGreaterThanOrEqual(15000 / STEP - 2);
  });

  it("프레임이 들쭉날쭉하고 가끔 크게 멈춰도(8~120ms) 고쳐지지 않고 시계를 따라간다", () => {
    let rand = 3;
    const gap = () => {
      rand = (rand * 1103515245 + 12345) % 2 ** 31;
      const r = rand % 100;
      return r < 5 ? 120 : r < 30 ? 33 : 8 + (r % 12);
    };
    const r = simulate(gap, 11);
    expect(r.corrections).toBe(0);
    // 프레임 하나의 간격(최대 120ms = 7.2걸음)보다 더 뒤처지지 않는다
    expect(r.maxBehind).toBeLessThan(120 / STEP + 1);
  });
});

// ── 공유 사건 (SPEC M5-50, ADR-36) ──
// 더미: 1차원 오르기 + 칸막이. walls 높이로는 오를 수 없고, action1이면 바로 위 칸막이를 부순다 (1회).
// 부순 걸음에는 아직 칸막이가 있고(다음 걸음부터 지나간다), 몸에 broke를 남겨 emit이 사건으로 낸다

interface GateWorld {
  walls: number[];
}
interface Gate {
  y: number;
  n: number;
  used: boolean;
  broke?: number;
}
type GateInput = { move?: { y: number }; action1?: boolean };
const gateRules: LaneRules<unknown, GateWorld, Gate, GateInput> = {
  config: () => ({}),
  world: () => ({ walls: [2, 5, 40, 80] }),
  start: () => ({ y: 0, n: 0, used: false }),
  step: (w, b, i) => {
    const hit = i?.action1 === true && !b.used && w.walls.includes(b.y + 1);
    const y = (i?.move?.y ?? 0) < 0 && !w.walls.includes(b.y + 1) ? b.y + 1 : b.y;
    return hit ? { y, n: b.n + 1, used: true, broke: b.y + 1 } : { y, n: b.n + 1, used: b.used };
  },
  finished: () => false,
  ranking: () => [],
  encode: (b) => ({ ...b }),
  decode: (d) => d as Gate,
  emit: (_w, _b, after) => (after.broke === undefined ? undefined : { cell: after.broke }),
  apply: (w, e) => {
    const cell = (e as { cell?: unknown } | null)?.cell;
    return typeof cell === "number" ? { walls: w.walls.filter((c) => c !== cell) } : w;
  },
};

function setupGate() {
  const clock = { ms: 0 };
  const sent: { seq: number; i: unknown[] }[] = [];
  const got: LaneSnapshot[] = [];
  const net = createLaneNet({
    rules: gateRules as LaneRules,
    manifest,
    me: "me",
    seed: 1,
    difficulty: "normal",
    send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
    autoTick: false,
    now: () => clock.ms,
  });
  net.net.onSnapshot((s) => got.push(s as LaneSnapshot));
  const last = () => got.at(-1)!;
  const mine = () => last().bodies.me as Gate;
  /** k걸음째까지 이 입력으로 걷는다 */
  const walk = (input: GateInput, k: number) => {
    net.net.send(input);
    clock.ms = atStep(k);
    net.tick();
  };
  return { net, sent, last, mine, clock, walk };
}
const gateSnap = (
  tick: number,
  bodies: Record<string, Gate>,
  ack: Record<string, number>,
  events?: LaneSnapshot["events"],
) => ({ tick, s: events ? { bodies, events } : { bodies }, ack }) satisfies SnapIn;
const start: Gate = { y: 1, n: 0, used: false };

describe("공유 사건 (SPEC M5-50)", () => {
  it("내가 부순 벽은 서버를 기다리지 않고 바로 지나가고, 씬에 넘기는 events에 내 예측 사건이 실린다", () => {
    const { net, mine, last, walk } = setupGate();
    net.receive(gateSnap(0, { me: start }, { me: 0 }));
    walk({ move: { y: -1 }, action1: true }, 1); // 1걸음: 칸막이 2를 부순다 (그 걸음엔 막힘)
    walk({ move: { y: -1 } }, 3); // 2·3걸음: 2를 지나 3까지 (5에 막히기 전)
    expect(mine()).toEqual({ y: 3, n: 3, used: true });
    expect(last().events).toEqual([{ e: { cell: 2 }, at: { me: 1 } }]);
  });

  it("서버가 내 사건을 확인하면(ack) 예측 사건 대신 서버 사건을 싣는다 — 두 번 실리지 않는다", () => {
    const { net, mine, last, walk } = setupGate();
    net.receive(gateSnap(0, { me: start }, { me: 0 }));
    walk({ move: { y: -1 }, action1: true }, 1);
    walk({ move: { y: -1 } }, 3);
    const server = [{ e: { cell: 2 }, at: { me: 1, other: 7 } }];
    net.receive(gateSnap(1, { me: { y: 1, n: 1, used: true, broke: 2 } }, { me: 1 }, server));
    expect(mine()).toEqual({ y: 3, n: 3, used: true });
    expect(last().events).toEqual(server);
  });

  it("남이 부순 벽: 알림을 받은 뒤의 걸음부터 지나가고, 이미 막혀 있던 예측은 서버 결과대로 고쳐진다", () => {
    const { net, mine, last, walk } = setupGate();
    net.receive(gateSnap(0, { me: start }, { me: 0 }));
    walk({ move: { y: -1 } }, 3); // 2에 막혀 y 1 그대로
    expect(mine()).toEqual({ y: 1, n: 3, used: false });
    // 서버: 내 1걸음을 쓴 뒤 상대가 2를 부쉈다 → 내 2·3걸음은 새 무대에서 다시 계산된다
    const server = [{ e: { cell: 2 }, at: { me: 1, other: 9 } }];
    net.receive(gateSnap(1, { me: { y: 1, n: 1, used: false } }, { me: 1 }, server));
    expect(mine()).toEqual({ y: 3, n: 3, used: false });
    expect(last().events).toEqual(server);
  });

  it("같은 벽을 내가 예측으로 부쉈는데 서버에선 남이 먼저 부쉈다: 내 횟수가 되돌아온다", () => {
    const { net, mine, walk } = setupGate();
    net.receive(gateSnap(0, { me: start }, { me: 0 }));
    walk({ move: { y: -1 } }, 1);
    walk({ move: { y: -1 }, action1: true }, 2); // 내 예측: 2걸음째에 2를 부숨
    expect(mine().used).toBe(true);
    // 서버: 내 1걸음 뒤 상대가 먼저 2를 부쉈다. 내 2걸음째 action1은 벽이 없어 아무 일도 없다
    const server = [{ e: { cell: 2 }, at: { me: 1, other: 4 } }];
    net.receive(gateSnap(1, { me: { y: 1, n: 1, used: false } }, { me: 1 }, server));
    expect(mine()).toEqual({ y: 2, n: 2, used: false });
  });

  // 서버 흉내 (위 simulate와 같은 지연 0~400ms) + 공유 world. otherBreakAt이 있으면 그 시각에 상대가 칸막이 40을 부순다
  const simulateGate = (otherBreakAt: number | undefined, seed: number) => {
    const { net, sent, mine, clock } = setupGate();
    let rand = seed;
    const next = () => {
      rand = (rand * 1103515245 + 12345) % 2 ** 31;
      return rand;
    };
    let world = gateRules.world(null as never, {});
    let server: Gate = { y: 0, n: 0, used: false };
    const events: NonNullable<LaneSnapshot["events"]> = [];
    let applied = 0;
    let delivered = 0;
    const toServer: { at: number; msg: { seq: number; i: unknown[] } }[] = [];
    const toClient: { at: number; snap: SnapIn }[] = [];
    let upAt = 0;
    let downAt = 0;
    let serverTick = 0;
    let corrections = 0;
    net.receive(gateSnap(0, { me: server }, { me: 0 }));
    while (clock.ms < 8000) {
      clock.ms += 1000 / 60;
      // 계속 오르며 부수기를 누른다 (첫 칸막이 2를 부수고, 5·40·80에 막힌다)
      net.net.send({ move: { y: -1 }, action1: Math.floor(clock.ms / 200) % 2 === 0 });
      net.net.frame!();
      for (const m of sent.slice(delivered)) {
        upAt = Math.max(upAt, clock.ms + (next() % 400));
        toServer.push({ at: upAt, msg: m });
      }
      delivered = sent.length;
      while ((serverTick + 1) * T.snapMs <= clock.ms) {
        serverTick += 1;
        const now = serverTick * T.snapMs;
        if (otherBreakAt !== undefined && now >= otherBreakAt && events.length === 1) {
          events.push({ e: { cell: 40 }, at: { me: applied, other: 1 } });
          world = gateRules.apply!(world, { cell: 40 });
        }
        for (const x of toServer.filter((y) => y.at <= now)) {
          x.msg.i.forEach((i, k) => {
            const before = server;
            server = gateRules.step(world, server, i as GateInput, STEP);
            const e = gateRules.emit!(world, before, server, 0);
            if (e) {
              world = gateRules.apply!(world, e);
              events.push({ e, at: { me: x.msg.seq + k, other: 0 } });
            }
          });
          applied = x.msg.seq + x.msg.i.length - 1;
        }
        toServer.splice(0, toServer.length, ...toServer.filter((y) => y.at > now));
        downAt = Math.max(downAt, now + (next() % 400));
        toClient.push({
          at: downAt,
          snap: gateSnap(serverTick, { me: server }, { me: applied }, [...events]),
        });
      }
      for (const x of toClient.filter((y) => y.at <= clock.ms)) {
        const before = JSON.stringify(mine());
        net.receive(x.snap);
        if (JSON.stringify(mine()) !== before) corrections++;
      }
      toClient.splice(0, toClient.length, ...toClient.filter((y) => y.at > clock.ms));
    }
    return { corrections, mine: mine(), server, events };
  };

  it("지연 시뮬레이션: 내 사건만 있으면 내 몸이 한 번도 고쳐지지 않는다", () => {
    const r = simulateGate(undefined, 7);
    expect(r.events.map((e) => e.e)).toEqual([{ cell: 2 }]);
    expect(r.corrections).toBe(0);
    expect(r.mine.y).toBe(4); // 2를 부수고 5에 막힌다
  });

  it("지연 시뮬레이션: 내 길과 상관없는 곳의 남의 사건은 내 몸을 고치지 않는다", () => {
    // 2를 부순 뒤 5에 막혀 있다가, 상대가 5가 아닌 40을 부숴도 5에 막힌 결과는 그대로다 → 고쳐짐 0
    const far = simulateGate(3000, 11);
    expect(far.corrections).toBe(0);
    expect(far.mine).toEqual(expect.objectContaining({ y: 4, used: true }));
  });
});

describe("공유 사건: 상대가 내 앞 벽을 부순다 (지연 시뮬레이션)", () => {
  it("서버 결과 = 브라우저 예측, 고쳐짐은 사건 무렵에만", () => {
    // 칸막이 2만 있고 나는 부수지 않는다. 상대가 1초에 2를 부순다
    const rulesNoBreak: LaneRules<unknown, GateWorld, Gate, GateInput> = {
      ...gateRules,
      world: () => ({ walls: [2] }),
    };
    const clock = { ms: 0 };
    const sent: { seq: number; i: unknown[] }[] = [];
    const got: LaneSnapshot[] = [];
    const net = createLaneNet({
      rules: rulesNoBreak as LaneRules,
      manifest,
      me: "me",
      seed: 1,
      difficulty: "normal",
      send: (msg) => sent.push({ seq: msg.seq, i: msg.i }),
      autoTick: false,
      now: () => clock.ms,
    });
    net.net.onSnapshot((s) => got.push(s as LaneSnapshot));
    const mine = () => got.at(-1)!.bodies.me as Gate;
    let world = rulesNoBreak.world(null as never, {});
    let server: Gate = { y: 0, n: 0, used: false };
    const events: NonNullable<LaneSnapshot["events"]> = [];
    let applied = 0;
    let delivered = 0;
    const toServer: { at: number; msg: { seq: number; i: unknown[] } }[] = [];
    const toClient: { at: number; snap: SnapIn }[] = [];
    let serverTick = 0;
    let corrections = 0;
    const LAG = 150;
    net.receive(gateSnap(0, { me: server }, { me: 0 }));
    const step = () => {
      clock.ms += 1000 / 60;
      net.net.send(clock.ms < 3000 ? { move: { y: -1 } } : { move: { y: 0 } });
      net.net.frame!();
      for (const m of sent.slice(delivered)) toServer.push({ at: clock.ms + LAG, msg: m });
      delivered = sent.length;
      while ((serverTick + 1) * T.snapMs <= clock.ms) {
        serverTick += 1;
        const now = serverTick * T.snapMs;
        if (now >= 1000 && events.length === 0) {
          events.push({ e: { cell: 2 }, at: { me: applied, other: 1 } });
          world = rulesNoBreak.apply!(world, { cell: 2 });
        }
        for (const x of toServer.filter((y) => y.at <= now)) {
          for (const i of x.msg.i) server = rulesNoBreak.step(world, server, i as GateInput, STEP);
          applied = x.msg.seq + x.msg.i.length - 1;
        }
        toServer.splice(0, toServer.length, ...toServer.filter((y) => y.at > now));
        toClient.push({
          at: now + LAG,
          snap: gateSnap(serverTick, { me: server }, { me: applied }, [...events]),
        });
      }
      for (const x of toClient.filter((y) => y.at <= clock.ms)) {
        const before = JSON.stringify(mine());
        net.receive(x.snap);
        if (JSON.stringify(mine()) !== before) corrections++;
      }
      toClient.splice(0, toClient.length, ...toClient.filter((y) => y.at > clock.ms));
    };
    while (clock.ms < 5000) step();
    // 3초부터 멈췄다 (멈춘 뒤에도 걸음마다 보내므로 걸음 수 n은 서버가 지연만큼 뒤다). 높이는 서버와 같다
    expect(server.y).toBeGreaterThan(2);
    expect(mine()).toEqual({ ...server, n: mine().n });
    expect(mine().n - server.n).toBeLessThanOrEqual((2 * LAG) / STEP + T.stepsPerMessage);
    // 고쳐짐은 사건이 처음 도착한 스냅샷 하나뿐 (그 뒤로는 서버 world를 같이 쓴다)
    expect(corrections).toBe(1);
  });
});

// ── 닿음 판정 (SPEC M5-104, ADR-53): 1차원 술래. 술래는 같은 높이의 상대에 닿으면 넘기고, 술래는 한 걸음에 두 칸 오른다 ──

interface Tag {
  id: string;
  y: number;
  n: number;
  it: boolean;
}
interface TagWorld {
  it: string;
  from: number;
}
const tagRules: LaneRules<unknown, TagWorld, Tag, { move?: { y: number } }> = {
  config: () => ({}),
  world: (_rng, _cfg, players) => ({ it: players?.[0] ?? "", from: 0 }),
  start: (w, slot) => ({ id: slot.id, y: 0, n: 0, it: w.it === slot.id }),
  step: (w, b, i) => {
    const n = b.n + 1;
    const it = w.it === b.id && n >= w.from;
    return { id: b.id, y: b.y + ((i?.move?.y ?? 0) < 0 ? (it ? 2 : 1) : 0), n, it };
  },
  finished: () => false,
  ranking: () => [],
  encode: (b) => ({ ...b }),
  decode: (d) => ({ ...(d as Tag) }),
  emit: () => undefined,
  touch: (w, a, t, arrive) =>
    a.body.it && w.it === a.id && a.body.y === t.body.y ? { it: t.id, from: arrive } : undefined,
  apply: (w, e) => {
    const { it, from } = (e ?? {}) as Partial<TagWorld>;
    return typeof it === "string" && typeof from === "number" ? { it, from } : w;
  },
};

function setupTag(me: string) {
  const clock = { ms: 0 };
  const sent: { seq: number; i: unknown[]; c?: unknown }[] = [];
  const got: LaneSnapshot[] = [];
  const net = createLaneNet({
    rules: tagRules as LaneRules,
    manifest,
    me,
    seed: 1,
    difficulty: "normal",
    send: (msg) => sent.push(msg),
    autoTick: false,
    now: () => clock.ms,
  });
  net.net.onSnapshot((s) => got.push(s as LaneSnapshot));
  const last = () => got.at(-1)!;
  const body = () => last().bodies[me] as Tag;
  const walk = (input: { move?: { y: number } }, k: number) => {
    net.net.send(input);
    clock.ms = atStep(k);
    net.tick();
  };
  return { net, sent, last, body, clock, walk };
}
const tagBody = (id: string, y: number, n: number, it = false): Tag => ({ id, y, n, it });
const tagSnap = (
  tick: number,
  bodies: Record<string, Tag>,
  ack: Record<string, number>,
  events?: LaneSnapshot["events"],
) => ({ tick, s: events ? { bodies, events } : { bodies }, ack }) satisfies SnapIn;

describe("닿음 판정 (SPEC M5-104)", () => {
  it("참가자 목록은 첫 스냅샷의 bodies로 만든다 (id 순서: a_first가 첫 술래)", () => {
    const { net, body, walk } = setupTag("me");
    net.receive(tagSnap(0, { me: tagBody("me", 0, 0), a_first: tagBody("a_first", 5, 0) }, {}));
    walk(up, 1);
    expect(body()).toEqual(tagBody("me", 1, 1, false));
  });

  it("술래인 내가 그리고 있는 상대 기록에 닿으면 바로 넘기고(예측 사건), 주장을 입력과 함께 보낸다", () => {
    const { net, sent, last, body, walk } = setupTag("me");
    net.receive(
      tagSnap(0, { me: tagBody("me", 0, 0, true), you: tagBody("you", 2, 0) }, { you: 0 }),
    );
    walk(up, 1); // 술래라 두 칸: y 2 → 상대 기록(걸음 0, y 2)에 닿는다
    expect(last().events).toEqual([
      { e: { it: "you", from: 1 + T.aheadSteps + 1 }, at: { me: 1 } },
    ]);
    walk(up, 3); // 넘긴 뒤로는 한 칸씩
    expect(body()).toEqual(tagBody("me", 4, 3, false));
    expect(sent).toEqual([{ t: "input", seq: 1, i: [up, up, up], c: [{ k: 0, to: "you", m: 0 }] }]);
  });

  it("서버가 확정하면 예측 사건 대신 서버 사건을 쓰고 내 몸은 그대로다", () => {
    const { net, last, body, walk } = setupTag("me");
    net.receive(
      tagSnap(0, { me: tagBody("me", 0, 0, true), you: tagBody("you", 2, 0) }, { you: 0 }),
    );
    walk(up, 3);
    const before = body();
    const confirmed = [{ e: { it: "you", from: 40 }, at: { me: 1, you: 0 } }];
    net.receive(
      tagSnap(
        1,
        { me: tagBody("me", 2, 1, true), you: tagBody("you", 2, 0) },
        { me: 1 },
        confirmed,
      ),
    );
    expect(body()).toEqual(before);
    expect(last().events).toEqual(confirmed);
  });

  it("서버가 거절하면(ack 뒤에도 사건이 없다) 넘김이 되돌아간다 — 다툼일 때뿐인 고쳐짐", () => {
    const { net, last, body, walk } = setupTag("me");
    net.receive(
      tagSnap(0, { me: tagBody("me", 0, 0, true), you: tagBody("you", 2, 0) }, { you: 0 }),
    );
    walk(up, 3);
    net.receive(
      tagSnap(1, { me: tagBody("me", 2, 1, true), you: tagBody("you", 2, 0) }, { me: 1 }),
    );
    expect(last().events).toBeUndefined();
    expect(body()).toEqual(tagBody("me", 6, 3, true));
  });

  it("ack 전에 다시 적용할 때도 주장할 때의 상대 몸으로 판정한다 (그 뒤 상대가 움직여도)", () => {
    const { net, last, walk } = setupTag("me");
    net.receive(
      tagSnap(0, { me: tagBody("me", 0, 0, true), you: tagBody("you", 2, 0) }, { you: 0 }),
    );
    walk(up, 1);
    // 상대는 그 뒤 멀리 갔고, 내 걸음 1은 아직 ack되지 않았다
    net.receive(
      tagSnap(1, { me: tagBody("me", 0, 0, true), you: tagBody("you", 9, 3) }, { you: 3 }),
    );
    expect(last().events).toEqual([
      { e: { it: "you", from: 1 + T.aheadSteps + 1 }, at: { me: 1 } },
    ]);
  });

  it("받는 사람: 도착 걸음 전에는 몸이 그대로라, 사건을 늦게 받아도 앞서 예측한 몸이 고쳐지지 않는다", () => {
    const { net, body, walk } = setupTag("you");
    net.receive(tagSnap(0, { me: tagBody("me", 0, 0, true), you: tagBody("you", 0, 0) }, {}));
    walk(up, 20); // 받는 사람은 한 칸씩 20걸음 앞서 예측했다
    expect(body()).toEqual(tagBody("you", 20, 20, false));
    // 서버는 흐른 걸음 5에서 넘김을 확정했다 → 도착 걸음 5 + 30 + 1 = 36
    const ev = [{ e: { it: "you", from: 36 }, at: { me: 5, you: 3 } }];
    net.receive(
      tagSnap(2, { me: tagBody("me", 5, 5, true), you: tagBody("you", 3, 3) }, { you: 3 }, ev),
    );
    expect(body()).toEqual(tagBody("you", 20, 20, false));
    walk(up, 36); // 도착 걸음부터 술래(두 칸)
    expect(body()).toEqual(tagBody("you", 20 + 15 + 2, 36, true));
  });
});
