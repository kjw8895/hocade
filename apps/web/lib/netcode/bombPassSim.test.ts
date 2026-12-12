// SPEC M5-104, Q138: 폭탄 돌리기 시제품 지연 시뮬레이션. 서버 흉내(laneRound와 같은 순서: 받는 즉시 걸음 적용, 몸 기록으로
// 닿음 주장 확정, 50ms마다 뒤처진 사람 채우고 스냅샷) + 사람마다 laneNet 하나. 사람마다 편도 지연·흔들림을 따로 준다.
// 봇: 폭탄을 들었으면 화면에 그리는 가장 가까운 사람에게 가고, 아니면 폭탄 든 사람에게서 도망친다.
//
// 잰다 (Q138):
//   corrections  내 몸이 서버 때문에 고쳐진 횟수 (스냅샷을 받은 순간 내 예측 몸이 바뀜). 폭발 취소도 여기에 잡힌다
//   flips        넘긴 사람 화면의 넘김이 서버에서 거절돼 되돌아간 횟수 (주장 수 − 확정된 넘김 수)
//   margin       받는 사람이 넘김 사건을 받은 순간 내 걸음과 도착 걸음의 차 (가장 작은 값. 1 이상이면 고쳐지지 않는다)
//   gap          받는 사람 화면에서 넘김 사건을 받은 순간 내 몸과 넘긴 사람(그리는 모습) 사이 거리 (반대쪽 어긋남, 기록만)
import { games } from "@hocade/games";
import {
  applyLaneEvents,
  createRng,
  emitLaneEvent,
  laneArriveStep,
  laneParticipants,
  laneTiming,
  touchLaneEvent,
  type LaneEvent,
  type LaneFrame,
  type LaneRules,
  type LaneSnapshot,
  type LaneTouchClaim,
  type PlayerId,
} from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createLaneNet, type LaneNet } from "./laneNet";
import { type SnapIn } from "./realtimeNet";

const { manifest } = games["bomb-pass"];
const rules = games["bomb-pass"].rules;
type Body = ReturnType<typeof rules.decode>;
type World = ReturnType<typeof rules.world>;
const T = laneTiming(manifest);

/** 0~1 결정적 난수 */
function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    return s / 2 ** 32;
  };
}

interface Link {
  /** 편도 지연 기본값과 흔들림 폭 (ms): 기본 + 0~jitter */
  base: number;
  jitter: number;
}

interface Msg {
  seq: number;
  i: unknown[];
  c?: LaneTouchClaim[];
}

interface Client {
  id: PlayerId;
  net: LaneNet;
  link: Link;
  sent: Msg[];
  delivered: number;
  upAt: number;
  downAt: number;
  toServer: { at: number; msg: Msg }[];
  toClient: { at: number; snap: SnapIn }[];
  mine: Body | null;
  frame: LaneFrame | undefined;
  corrections: number;
  claims: number;
  seenEvents: number;
  /** 폭탄을 든 채 화면에서 넘길 수 있는 상대에 닿아 있는데 넘기지 못한 프레임 (검증 시간 상한·기록 걸음 차이) */
  blocked: number;
}

interface Runner {
  body: Body;
  steps: number;
  finishedStep?: number;
  history: Map<number, Body>;
}

export function simulate(links: Link[], seed: number) {
  const rand = lcg(seed);
  const ids = links.map((_, i) => `p${String(i).padStart(2, "0")}`);
  const cfg = rules.config(manifest.defaultDifficulty);
  // ── 서버 흉내 (apps/server/room/laneRound.ts와 같은 순서) ──
  const seedWorld: World = rules.world(createRng(seed), cfg, laneParticipants(ids));
  let world = seedWorld;
  const runners = new Map<PlayerId, Runner>();
  ids.forEach((id, index) => {
    const body = rules.start(world, { id, index });
    runners.set(id, { body, steps: 0, history: new Map([[0, body]]) });
  });
  const historySteps = T.behindSteps + T.aheadSteps + T.touchSteps + T.stepsPerMessage + 1;
  const events: LaneEvent[] = [];
  let ms = 0;
  const elapsed = () => Math.floor(ms / T.stepMs);
  const arrive = () => laneArriveStep(elapsed(), T);
  const push = (e: object) => {
    world = applyLaneEvents(rules as LaneRules, world, [{ e }]) as World;
    const at: Record<PlayerId, number> = {};
    for (const [id, r] of runners) at[id] = r.steps;
    events.push({ e, at });
  };
  const advance = (id: PlayerId, r: Runner, input: unknown, claims: LaneTouchClaim[] = []) => {
    const before = r.body;
    r.body = rules.step(world, before, input, T.stepMs);
    r.steps += 1;
    r.history.set(r.steps, r.body);
    r.history.delete(r.steps - historySteps);
    const e = emitLaneEvent(rules as LaneRules, world, before, r.body, arrive());
    if (e !== undefined) push(e);
    for (const c of claims) {
      const seen = runners.get(c.to)?.history.get(c.m);
      if (seen === undefined) continue;
      const t = touchLaneEvent(
        rules as LaneRules,
        world,
        { id, body: r.body, step: r.steps },
        { id: c.to, body: seen, step: c.m },
        arrive(),
        T,
      );
      if (t !== undefined) push(t);
    }
    if (rules.finished(world, r.body)) r.finishedStep = r.steps;
  };
  const onMessage = (id: PlayerId, msg: Msg) => {
    const r = runners.get(id)!;
    const limit = Math.min(T.maxSteps, elapsed() + T.aheadSteps);
    for (let k = 0; k < msg.i.length; k++) {
      const seq = msg.seq + k;
      if (r.finishedStep !== undefined || seq > limit) break;
      if (seq <= r.steps) continue;
      while (r.steps < seq - 1 && r.finishedStep === undefined) advance(id, r, undefined);
      if (r.finishedStep === undefined) {
        advance(
          id,
          r,
          msg.i[k],
          msg.c?.filter((c) => c.k === k),
        );
      }
    }
  };
  let tick = 0;
  const snapshot = (): SnapIn => {
    const bodies: Record<PlayerId, unknown> = {};
    const done: Record<PlayerId, number> = {};
    const ack: Record<PlayerId, number> = {};
    for (const [id, r] of runners) {
      bodies[id] = rules.encode(r.body);
      ack[id] = r.steps;
      if (r.finishedStep !== undefined) done[id] = r.finishedStep;
    }
    const s: LaneSnapshot = { bodies };
    if (Object.keys(done).length > 0) s.done = done;
    if (events.length > 0) s.events = events.slice();
    return { tick, s, ack };
  };

  // ── 사람마다 브라우저 ──
  const delay = (l: Link) => l.base + rand() * l.jitter;
  const clients: Client[] = ids.map((id, i) => {
    const sent: Msg[] = [];
    const c: Client = {
      id,
      net: createLaneNet({
        rules: rules as LaneRules,
        manifest,
        me: id,
        seed,
        difficulty: manifest.defaultDifficulty,
        send: (msg) => sent.push({ seq: msg.seq, i: msg.i, ...(msg.c ? { c: msg.c } : {}) }),
        autoTick: false,
        now: () => ms,
      }),
      link: links[i]!,
      sent,
      delivered: 0,
      upAt: 0,
      downAt: 0,
      toServer: [],
      toClient: [],
      mine: null,
      frame: undefined,
      corrections: 0,
      claims: 0,
      seenEvents: 0,
      blocked: 0,
    };
    c.net.net.onSnapshot((snap) => {
      const raw = (snap as LaneSnapshot).bodies[id];
      c.mine = raw === undefined ? null : rules.decode(raw);
    });
    return c;
  });
  const broadcast = () => {
    const snap = snapshot();
    for (const c of clients) {
      c.downAt = Math.max(c.downAt, ms + delay(c.link));
      c.toClient.push({ at: c.downAt, snap });
    }
  };
  broadcast();

  let margin = Number.POSITIVE_INFINITY;
  const dSamples: number[] = [];
  const lags: number[] = [];
  let gap = 0;
  const passGaps: number[] = [];
  const decodeDraw = (d: { curr: unknown } | undefined) =>
    d === undefined ? undefined : rules.decode(d.curr);

  /** 봇 입력: 들었으면 가장 가까운 사람에게, 아니면 가장 가까운 폭탄 든 사람에게서 멀어진다 (조금 흔들며) */
  const botInput = (c: Client) => {
    const me = decodeDraw(c.frame?.me) ?? c.mine;
    if (!me || me.out !== null) return { move: { x: 0, y: 0 } };
    const others = Object.entries(c.frame?.others ?? {})
      .map(([, d]) => rules.decode(d.curr))
      .filter((b) => b.out === null);
    const holding = me.hold;
    const pool = holding ? others : others.filter((b) => b.hold);
    let dx = (rand() - 0.5) * 0.6;
    let dy = (rand() - 0.5) * 0.6;
    const near = pool.sort(
      (a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y),
    )[0];
    if (near) {
      const sign = holding ? 1 : -1;
      dx += sign * (near.x - me.x);
      dy += sign * (near.y - me.y);
    }
    const len = Math.hypot(dx, dy) || 1;
    return { move: { x: dx / len, y: dy / len } };
  };

  const endMs = manifest.durationSec * 1000;
  let nextSnapAt = T.snapMs;
  while (ms < endMs) {
    ms += 1000 / 60;
    for (const c of clients) {
      // 입력과 프레임 (화면 60Hz)
      c.net.net.send(botInput(c));
      c.frame = c.net.net.frame!() as LaneFrame | undefined;
      // 상대 그리기 지연 D (아직 뛰는 상대만. 끝난 상대는 새 기록이 없어 D가 상한까지 커진다)
      const drawn = Object.entries(c.frame?.others ?? {});
      const delays = c.net.delays();
      for (const [id, d] of drawn) {
        if (!d.done && rules.decode(d.curr).out === null && delays[id] !== undefined) {
          dSamples.push(delays[id]);
        }
      }
      // 화면에서 넘길 수 있는 상대에 닿아 있는데(검증 시간 상한을 빼고 규칙상 넘김) 이 프레임에 넘기지 못했다
      const me = decodeDraw(c.frame?.me);
      if (me && me.out === null && me.hold) {
        const snap = c.net.lastSnapshot() as LaneSnapshot | undefined;
        const w = applyLaneEvents(rules as LaneRules, seedWorld, snap?.events) as World;
        const could = drawn.some(
          ([id, d]) =>
            rules.touch(w, { id: c.id, body: me }, { id, body: rules.decode(d.curr) }, 0) !==
            undefined,
        );
        if (could && !c.sent.slice(c.delivered).some((m) => m.c)) c.blocked++;
      }
      for (const m of c.sent.slice(c.delivered)) {
        if (m.c) {
          c.claims += m.c.length;
          for (const x of m.c) lags.push(m.seq + x.k - x.m);
        }
        c.upAt = Math.max(c.upAt, ms + delay(c.link));
        c.toServer.push({ at: c.upAt, msg: m });
      }
      c.delivered = c.sent.length;
    }
    // 서버: 도착한 입력부터 (받는 즉시 적용)
    for (const c of clients) {
      const due = c.toServer.filter((x) => x.at <= ms);
      c.toServer = c.toServer.filter((x) => x.at > ms);
      for (const x of due) onMessage(c.id, x.msg);
    }
    while (nextSnapAt <= ms) {
      const floor = Math.floor(nextSnapAt / T.stepMs) - T.behindSteps;
      for (const [id, r] of runners) {
        while (r.steps < floor && r.finishedStep === undefined) advance(id, r, undefined);
      }
      tick += 1;
      broadcast();
      nextSnapAt += T.snapMs;
    }
    // 브라우저: 도착한 스냅샷
    for (const c of clients) {
      const due = c.toClient.filter((x) => x.at <= ms);
      c.toClient = c.toClient.filter((x) => x.at > ms);
      for (const x of due) {
        const before = JSON.stringify(c.mine);
        c.net.receive(x.snap);
        if (c.mine !== null && before !== "null" && JSON.stringify(c.mine) !== before) {
          c.corrections++;
        }
        // 나에게 오는 넘김을 처음 본 순간
        const evs = (x.snap.s as LaneSnapshot).events ?? [];
        for (const ev of evs.slice(c.seenEvents)) {
          const e = ev.e as { t: string; to?: string; from?: string; arrive: number };
          if (e.t !== "pass" || e.to !== c.id || !c.mine) continue;
          margin = Math.min(margin, e.arrive - c.mine.n);
          const giver = decodeDraw(c.frame?.others?.[e.from!]);
          if (giver) {
            const d = Math.hypot(giver.x - c.mine.x, giver.y - c.mine.y);
            passGaps.push(d);
            gap = Math.max(gap, d);
          }
        }
        c.seenEvents = Math.max(c.seenEvents, evs.length);
      }
    }
    if ([...runners.values()].every((r) => r.finishedStep !== undefined)) break;
  }
  const passes = events.filter((e) => (e.e as { t: string }).t === "pass");
  const booms = events.filter((e) => (e.e as { t: string }).t === "boom");
  const confirmed = (id: PlayerId) =>
    passes.filter((e) => (e.e as { from: string }).from === id).length;
  return {
    corrections: clients.map((c) => c.corrections),
    flips: clients.map((c) => c.claims - confirmed(c.id)),
    passes: passes.length,
    booms: booms.length,
    margin,
    gap,
    meanGap: passGaps.length ? passGaps.reduce((a, b) => a + b, 0) / passGaps.length : 0,
    /** 상대 그리기 지연 D (ms): 중앙값·95% */
    d: { p50: pct(dSamples, 0.5), p95: pct(dSamples, 0.95) },
    /** 넘김 주장의 내 걸음 − 상대 기록 걸음 (최대) */
    maxLag: Math.max(0, ...lags),
    blockedFrames: clients.map((c) => c.blocked),
    seconds: ms / 1000,
  };
}

const pct = (xs: number[], q: number) => {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!);
};

/** 편도 0~400ms (기본 0 + 흔들림 0~400) 인 사람 */
const jittery: Link = { base: 0, jitter: 400 };
const good: Link = { base: 20, jitter: 30 };
const far: Link = { base: 200, jitter: 200 };

describe("폭탄 돌리기 지연 시뮬레이션 (SPEC M5-104, Q138)", () => {
  // 마지막 값은 넘김이 있어야 하는지. 둘 다 편도 0~400ms인 2명은 상대 그리기 지연 D가 0.7초 안팎이라 대부분 검증 시간
  // 상한(0.5초, Q138)에 막혀 넘김 횟수가 운에 달렸다 (전송 20Hz에서 3번, 60Hz 시험에서 0번). 넘김을 막는 것은 상한을
  // 정할 때 다루고(Q138, M5-105), 여기서는 고쳐짐·뒤집힘이 없는지만 본다
  it.each([
    ["3명, 모두 편도 0~400ms", [jittery, jittery, jittery], 1, true],
    ["3명, 좋은 망·먼 망·흔들리는 망", [good, far, jittery], 2, true],
    ["2명, 편도 0~400ms", [jittery, jittery], 3, false],
  ] as const)(
    "%s: 내 몸 고쳐짐 0, 넘김 뒤집힘 0, 받는 사람 예측이 도착 걸음 전",
    (_name, links, seed, passes) => {
      const r = simulate([...links], seed);
      console.info(_name, r);
      if (passes) expect(r.passes).toBeGreaterThan(0);
      expect(r.booms).toBeGreaterThan(0);
      expect(r.corrections).toEqual(links.map(() => 0));
      expect(r.flips).toEqual(links.map(() => 0));
      expect(r.margin).toBeGreaterThanOrEqual(1);
    },
  );

  it("PC·LTE 망 3명: 화면에서 닿으면 늘 넘긴다 (검증 시간 상한 0.5초에 막히지 않는다)", () => {
    const pc = { base: 15, jitter: 40 };
    const lte = { base: 40, jitter: 120 };
    for (const links of [
      [pc, pc, pc],
      [lte, lte, lte],
    ]) {
      const r = simulate(links, 1);
      console.info(r);
      expect(r.blockedFrames).toEqual([0, 0, 0]);
      expect(r.corrections).toEqual([0, 0, 0]);
    }
  });

  // 폭탄이 1개라 넘길 수 있는 사람이 한 명뿐이어서 12명이어도 두 넘김이 다투지 않는다 (SPEC Q139).
  // 4명당 1개 시안(12명 폭탄 3개)에서는 늦게 도착한 넘김이 거절돼 60초에 1~3번 되돌아갔다
  it(
    "12명, 편도 0~400ms: 내 몸 고쳐짐 0, 넘김 뒤집힘 0, 받는 사람 예측이 도착 걸음 전",
    { timeout: 60_000 },
    () => {
      const r = simulate(
        Array.from({ length: 12 }, () => jittery),
        4,
      );
      console.info("12명", r);
      expect(r.passes).toBeGreaterThan(0);
      expect(r.booms).toBe(1);
      expect(r.margin).toBeGreaterThanOrEqual(1);
      expect(r.corrections).toEqual(r.flips.map(() => 0));
      expect(r.flips).toEqual(r.corrections.map(() => 0));
    },
  );
});
