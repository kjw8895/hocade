// M5-30: 사람마다 진행 연결 (ADR-31) — 첫 스냅샷 뒤부터 틱마다 입력 하나, 내 몸은 서버 몸 + ack 이후 입력,
// 지연·흔들림이 있어도 내 몸이 한 번도 고쳐지지 않는다 (서버가 같은 입력을 같은 순서로 쓰므로)
import {
  LANE_MAX_BEHIND_TICKS,
  type GameManifest,
  type LaneRules,
  type LaneSnapshot,
} from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createLaneNet } from "./laneNet";
import { INTERP_TICKS, type SnapIn } from "./realtimeNet";

// 더미: 1차원 오르기. move.y < 0(위)이면 걸음마다 1 오른다. 높이 GOAL이면 끝
interface Body {
  y: number;
  n: number;
}
const GOAL = 1000;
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
const manifest = { id: "dummy", tickRate: 20, durationSec: 60 } as unknown as GameManifest;
const up = { move: { x: 0, y: -1 } };
const still = { move: { x: 0, y: 0 } };

function setup() {
  /** 가짜 시계 (ms). 그대로 두면 밀린 걸음이 없어 tick 한 번에 한 걸음 */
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
  return { net, sent, got, mine, clock };
}
const snap = (tick: number, bodies: Record<string, Body>, ack: Record<string, number> = {}) =>
  ({ tick, s: { bodies }, ack }) satisfies SnapIn;

describe("입력 전송", () => {
  it("첫 스냅샷 전에는 걷지 않는다", () => {
    const { net, sent } = setup();
    net.net.send(up);
    net.tick();
    net.tick();
    expect(sent).toEqual([]);
  });

  it("가만히 있어도 틱마다 하나씩 번호를 붙여 보낸다 (SPEC Q71: 묶지 않음)", () => {
    const { net, sent } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(still);
    net.tick();
    net.net.send(up);
    net.tick();
    net.tick();
    expect(sent).toEqual([
      { seq: 1, i: [still] },
      { seq: 2, i: [up] },
      { seq: 3, i: [up] },
    ]);
  });

  it("끝나면 더 보내지 않는다", () => {
    const { net, sent } = setup();
    net.receive(snap(0, { me: { y: GOAL - 1, n: 0 } }, { me: 0 }));
    net.net.send(up);
    net.tick();
    net.tick();
    expect(sent.map((m) => m.seq)).toEqual([1]);
  });
});

describe("타이머가 늦게 불릴 때 (느린 기기, 부하)", () => {
  it("시계보다 뒤처진 만큼 그 틱에 몰아 진행하고 4개씩 나눠 보낸다", () => {
    const { net, sent, mine, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    clock.ms = 50;
    net.tick();
    // 다음 타이머가 500ms 늦게 불렸다: 걸음 11이어야 하는데 1이다 → 10걸음
    clock.ms = 50 * 11;
    net.tick();
    expect(sent).toEqual([
      { seq: 1, i: [up] },
      { seq: 2, i: [up, up, up, up] },
      { seq: 6, i: [up, up, up, up] },
      { seq: 10, i: [up, up] },
    ]);
    expect(mine()).toEqual({ y: 11, n: 11 });
  });

  it(`한 틱에 ${LANE_MAX_BEHIND_TICKS}걸음까지만 따라잡는다 (그보다 늦으면 서버가 채운 걸음에서 이어 간다)`, () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    clock.ms = 50 * 100;
    net.tick();
    expect(sent.flatMap((m) => m.i)).toHaveLength(LANE_MAX_BEHIND_TICKS);
    expect(sent.at(-1)!.seq + sent.at(-1)!.i.length - 1).toBe(LANE_MAX_BEHIND_TICKS);
  });

  it("첫 스냅샷 처리가 늦었어도 다음 스냅샷의 틱으로 시계를 당겨 따라잡는다", () => {
    const { net, sent, mine, clock } = setup();
    // 화면을 불러오느라 틱 0 스냅샷을 1.5초 늦게 처리했다
    clock.ms = 1500;
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    // 바로 다음 스냅샷은 서버 틱 31: 서버는 이미 31걸음 흘렀다
    clock.ms = 1550;
    net.receive(snap(31, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    net.tick();
    net.tick();
    expect(sent.flatMap((m) => m.i)).toHaveLength(31);
    expect(mine()).toEqual({ y: 31, n: 31 });
  });

  it("시계는 앞으로만 당긴다: 늦게 온 스냅샷이 시계를 늦추지 않는다", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    // 틱 5 스냅샷이 1초 늦게 도착했다 (흐른 걸음 25)
    clock.ms = 1250;
    net.receive(snap(5, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.tick();
    expect(sent.flatMap((m) => m.i)).toHaveLength(LANE_MAX_BEHIND_TICKS);
  });

  it("누른 순간은 몰아 진행한 첫 걸음에만, 나머지는 지금 누르고 있는 그대로", () => {
    const { net, sent, clock } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send({ ...still, action1: true });
    net.net.send(still); // 한 틱 안에 눌렀다 뗐다
    clock.ms = 50 * 3;
    net.tick();
    expect(sent).toEqual([{ seq: 1, i: [{ ...still, action1: true }, still, still] }]);
  });

  it("타이머가 절반만 불려도 시계를 따라가고, 지연이 흔들려도 내 몸이 한 번도 고쳐지지 않는다", () => {
    const { net, sent, mine, clock } = setup();
    let server: Body = { y: 0, n: 0 };
    let applied = 0;
    const toServer: { at: number; msg: { seq: number; i: unknown[] } }[] = [];
    const toClient: { at: number; snap: SnapIn }[] = [];
    net.receive(snap(0, { me: server }, { me: 0 }));
    let rand = 11;
    const next = () => {
      rand = (rand * 1103515245 + 12345) % 2 ** 31;
      return rand;
    };
    let upAt = 0;
    let downAt = 0;
    let expected: Body = { y: 0, n: 0 };
    let corrections = 0;
    for (let t = 1; t <= 300; t++) {
      clock.ms = t * 50;
      const input = Math.floor(t / 7) % 2 === 0 ? up : still;
      net.net.send(input);
      // 타이머가 대략 두 번에 한 번만 불린다 (측정: 창 6개 동시면 45%)
      if (next() % 100 < 45) {
        const before = sent.length;
        net.tick();
        for (const m of sent.slice(before)) {
          for (const i of m.i) expected = rules.step(null, expected, i as never, 50);
          upAt = Math.max(upAt, t + (next() % 9));
          toServer.push({ at: upAt, msg: m });
        }
      }
      if (JSON.stringify(mine()) !== JSON.stringify(expected)) corrections++;
      for (const m of toServer.filter((x) => x.at <= t)) {
        for (const i of m.msg.i) server = rules.step(null, server, i as never, 50);
        applied = m.msg.seq + m.msg.i.length - 1;
      }
      toServer.splice(0, toServer.length, ...toServer.filter((x) => x.at > t));
      downAt = Math.max(downAt, t + (next() % 9));
      toClient.push({ at: downAt, snap: snap(t, { me: server }, { me: applied }) });
      for (const x of toClient.filter((y) => y.at <= t)) net.receive(x.snap);
      toClient.splice(0, toClient.length, ...toClient.filter((x) => x.at > t));
      if (JSON.stringify(mine()) !== JSON.stringify(expected)) corrections++;
      // 서버 기준으로 1초 넘게 뒤처지지 않는다 (서버가 입력 없음으로 채우지 않는다)
      expect(t - mine().n).toBeLessThanOrEqual(LANE_MAX_BEHIND_TICKS);
    }
    expect(corrections).toBe(0);
    expect(mine().n).toBeGreaterThanOrEqual(300 - LANE_MAX_BEHIND_TICKS);
  });
});

describe("내 몸 예측", () => {
  it("서버 몸 + ack 이후 입력", () => {
    const { net, mine } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    for (let k = 0; k < 5; k++) net.tick();
    expect(mine()).toEqual({ y: 5, n: 5 });
    // 서버가 2걸음까지 썼다
    net.receive(snap(1, { me: { y: 2, n: 2 } }, { me: 2 }));
    expect(mine()).toEqual({ y: 5, n: 5 });
  });

  it("서버가 뒤처진 나를 입력 없음으로 채웠으면(ack가 내 번호보다 앞섬) 서버 걸음에서 이어 간다", () => {
    const { net, sent, mine } = setup();
    net.receive(snap(0, { me: { y: 0, n: 0 } }, { me: 0 }));
    net.net.send(up);
    net.tick(); // seq 1
    net.receive(snap(30, { me: { y: 0, n: 10 } }, { me: 10 }));
    expect(mine()).toEqual({ y: 0, n: 10 });
    // 채웠다는 것은 서버가 적어도 10 + LANE_MAX_BEHIND_TICKS(=30)걸음 흘렀다는 뜻: 11번부터 30번까지 따라잡는다
    net.tick();
    expect(sent.filter((m) => m.seq > 10).flatMap((m) => m.i)).toHaveLength(20);
    expect(sent.at(-1)!.seq + sent.at(-1)!.i.length - 1).toBe(30);
    expect(mine()).toEqual({ y: 20, n: 30 });
  });

  it("지연이 흔들려도 내 몸이 한 번도 고쳐지지 않는다 (지연 0~8틱, 300틱)", () => {
    const { net, sent, mine } = setup();
    // 서버 흉내: 받은 입력을 번호 순서대로 바로 쓴다 (laneRound와 같다)
    let server: Body = { y: 0, n: 0 };
    let applied = 0;
    const toServer: { at: number; msg: { seq: number; i: unknown[] } }[] = [];
    const toClient: { at: number; snap: SnapIn }[] = [];
    net.receive(snap(0, { me: server, you: { y: 0, n: 0 } }, { me: 0 }));
    let rand = 7;
    const delay = () => {
      rand = (rand * 1103515245 + 12345) % 2 ** 31;
      return rand % 9;
    };
    // WebSocket은 순서를 지킨다: 앞 메시지보다 먼저 도착하지 않는다
    let upAt = 0;
    let downAt = 0;
    let expected: Body = { y: 0, n: 0 };
    let corrections = 0;
    for (let t = 1; t <= 300; t++) {
      // 위·멈춤을 섞는다
      const input = Math.floor(t / 7) % 2 === 0 ? up : still;
      net.net.send(input);
      const before = sent.length;
      net.tick();
      if (sent.length > before) {
        expected = rules.step(null, expected, input, 50);
        upAt = Math.max(upAt, t + delay());
        toServer.push({ at: upAt, msg: sent.at(-1)! });
      }
      if (JSON.stringify(mine()) !== JSON.stringify(expected)) corrections++;
      // 서버: 이번 틱에 도착한 입력을 쓰고 스냅샷을 보낸다
      for (const m of toServer.filter((x) => x.at <= t)) {
        server = rules.step(null, server, m.msg.i[0] as never, 50);
        applied = m.msg.seq;
      }
      toServer.splice(0, toServer.length, ...toServer.filter((x) => x.at > t));
      downAt = Math.max(downAt, t + delay());
      toClient.push({
        at: downAt,
        snap: snap(t, { me: server, you: { y: t, n: t } }, { me: applied }),
      });
      for (const s of toClient.filter((x) => x.at <= t)) net.receive(s.snap);
      toClient.splice(0, toClient.length, ...toClient.filter((x) => x.at > t));
      if (JSON.stringify(mine()) !== JSON.stringify(expected)) corrections++;
    }
    expect(corrections).toBe(0);
    expect(mine().n).toBe(300);
  });
});

describe("상대 (과거 상태)", () => {
  it(`받은 스냅샷을 0~${INTERP_TICKS}틱 늦게 따라간다 (realtimeNet과 같은 규칙, SPEC M4-24)`, () => {
    const { net, got } = setup();
    const lags: number[] = [];
    for (let t = 0; t <= 30; t++) {
      net.receive(snap(t, { me: { y: 0, n: 0 }, you: { y: t, n: t } }, { me: 0 }));
      net.tick();
      if (t >= 10) lags.push(t - (got.at(-1)!.past!.bodies.you as Body).y);
    }
    expect(Math.min(...lags)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...lags)).toBeLessThanOrEqual(INTERP_TICKS);
    // snapshot의 상대는 받은 그대로(가장 최근)
    expect((got.at(-1)!.s.bodies.you as Body).y).toBe(30);
  });
});
