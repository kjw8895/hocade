// M5-35: 카운트다운 동안 실시간 게임 화면을 먼저 보여 주는 net — 연결 전에는 시작 상태만 보내고 입력은 버리며,
// playing에서 진짜 연결에 이으면 그쪽 스냅샷·입력을 그대로 넘긴다
import { games } from "@hocade/games";
import {
  createRng,
  type GameModule,
  type GameSceneContext,
  type RealtimeRules,
  type Rng,
} from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { previewsStage } from "@hocade/shared";
import { createStageNet, previewSnapshot } from "./stageNet";

const players = [
  { id: "a", index: 0 },
  { id: "b", index: 1 },
];

/** 진짜 연결 흉내: 보낸 입력을 모으고, push로 스냅샷을 낸다 */
function fakeNet() {
  const sent: unknown[] = [];
  const listeners = new Set<(s: unknown, c?: unknown, p?: unknown) => void>();
  const net: GameSceneContext["net"] = {
    send: (i) => void sent.push(i),
    onSnapshot(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
  };
  const push = (s: unknown) => {
    for (const cb of listeners) cb(s, `c${String(s)}`, `p${String(s)}`);
  };
  return { net, sent, push, listeners };
}

describe("stageNet", () => {
  it("연결 전: 시작 상태를 지금·나중 구독자 모두에게 보내고, 입력은 버린다", () => {
    const stage = createStageNet();
    const got: unknown[][] = [];
    stage.net.onSnapshot((...a) => got.push(a));
    stage.show("start");
    stage.net.send({ action1: true });
    const late: unknown[][] = [];
    stage.net.onSnapshot((...a) => late.push(a));
    expect(got).toEqual([["start", "start", "start"]]);
    expect(late).toEqual([["start", "start", "start"]]);
  });

  it("연결 뒤: 진짜 스냅샷·입력을 그대로 넘기고 시작 상태는 다시 보내지 않는다", () => {
    const stage = createStageNet();
    const got: unknown[][] = [];
    stage.net.onSnapshot((...a) => got.push(a));
    stage.show("start");
    const real = fakeNet();
    stage.attach(real.net);
    stage.net.send({ action1: true });
    real.push(1);
    stage.show("again"); // 연결 뒤에는 무시
    expect(got).toEqual([
      ["start", "start", "start"],
      [1, "c1", "p1"],
    ]);
    expect(real.sent).toEqual([{ action1: true }]);
  });

  it("떼면 진짜 연결 구독을 풀고 입력도 보내지 않는다", () => {
    const stage = createStageNet();
    const real = fakeNet();
    stage.attach(real.net);
    stage.detach();
    stage.net.send({ action1: true });
    expect(real.listeners.size).toBe(0);
    expect(real.sent).toEqual([]);
  });
});

/**
 * 실시간 대결(B형) 흉내: 지금 등록된 B형 게임이 없어 테스트 안에서 만든다.
 * init이 시드 난수로 자리를 정해, 같은 시드면 서버(realtimeRound.start)와 같은 시작 상태인지 볼 수 있다
 */
const realtimeRules = {
  config: (difficulty: string) => ({ difficulty }),
  init: (slots: readonly { id: string; index: number }[], rng: Rng) => ({
    bodies: slots.map((s) => ({ id: s.id, x: rng.int(0, 99) })),
  }),
  step: (state: unknown) => state,
  isOver: () => false,
  ranking: () => [],
  encode: (state: unknown) => ({ ...(state as object) }),
  decode: (data: unknown) => data,
} as unknown as RealtimeRules;
const realtime = {
  manifest: { ...games.gugudan.manifest, id: "fake-realtime", kind: "realtime" },
  rules: realtimeRules,
} as unknown as GameModule;

describe("previewSnapshot", () => {
  const stairs = games["patience-stairs"] as GameModule;

  it("실시간 대결·사람마다 진행만 화면을 먼저 보여 준다", () => {
    expect(previewsStage(stairs.manifest)).toBe(true);
    expect(previewsStage(realtime.manifest)).toBe(true);
    expect(previewsStage(games.gugudan.manifest)).toBe(false);
    expect(previewsStage(games.flags.manifest)).toBe(false);
    expect(previewSnapshot(games.gugudan as GameModule, 1, "normal", players)).toBeUndefined();
  });

  it("사람마다 진행: 서버(laneRound.start)와 같은 시작 몸 — 모두 바닥", () => {
    const rules = games["patience-stairs"].rules;
    const cfg = rules.config("normal");
    const world = rules.world(createRng(5), cfg);
    expect(previewSnapshot(stairs, 5, "normal", players)).toEqual({
      bodies: {
        a: rules.encode(rules.start(world, players[0]!)),
        b: rules.encode(rules.start(world, players[1]!)),
      },
    });
  });

  it("실시간 대결: 서버(realtimeRound.start)와 같은 init — 같은 시드면 같은 시작 상태", () => {
    const snap = previewSnapshot(realtime, 5, "normal", players);
    const rng = createRng(5);
    expect(snap).toEqual({
      bodies: [
        { id: "a", x: rng.int(0, 99) },
        { id: "b", x: rng.int(0, 99) },
      ],
    });
  });
});
