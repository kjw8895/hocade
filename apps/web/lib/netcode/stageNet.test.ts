// M5-35: 카운트다운 동안 실시간 게임 화면을 먼저 보여 주는 net — 연결 전에는 시작 상태만 보내고 입력은 버리며,
// playing에서 진짜 연결에 이으면 그쪽 스냅샷·입력을 그대로 넘긴다
import { games } from "@hocade/games";
import { createRng, type GameModule, type GameSceneContext } from "@hocade/shared";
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

describe("previewSnapshot", () => {
  const stairs = games["patience-stairs"] as GameModule;
  const poke = games["poke-out"] as GameModule;

  it("실시간 대결·사람마다 진행만 화면을 먼저 보여 준다", () => {
    expect(previewsStage(stairs.manifest)).toBe(true);
    expect(previewsStage(poke.manifest)).toBe(true);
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

  it("실시간 대결: 서버(realtimeRound.start)와 같은 init — 씬이 decode할 수 있다", () => {
    const rules = games["poke-out"].rules;
    const snap = previewSnapshot(poke, 5, "normal", players);
    expect(snap).toEqual(rules.encode(rules.init(players, createRng(5), rules.config("normal"))));
    expect(() => rules.decode(snap)).not.toThrow();
  });
});
