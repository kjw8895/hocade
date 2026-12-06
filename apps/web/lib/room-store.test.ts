import type { RoomView } from "@hocade/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { REACTION_MAX_SHOWN, REACTION_SHOW_MS } from "./reactions";
import { applyServerMsg, useRoomStore } from "./room-store";

const VIEW: RoomView = {
  code: "K7QM",
  phase: "lobby",
  endsAt: null,
  hostId: "g_a",
  players: [{ id: "g_a", nickname: "A", index: 0, connected: true }],
  settings: {
    capacity: 12,
    rounds: ["random", "random", "random"],
    difficulty: "normal",
    excluded: [],
  },
};

describe("applyServerMsg", () => {
  it("welcome은 전체 상태로 바꾼다", () => {
    expect(applyServerMsg(null, { t: "welcome", you: "g_a", state: VIEW, serverTime: 0 })).toBe(
      VIEW,
    );
  });

  it("state patch는 바뀐 필드만 덮어쓴다", () => {
    const players = [...VIEW.players, { id: "g_b", nickname: "B", index: 1, connected: true }];
    expect(applyServerMsg(VIEW, { t: "state", patch: { players, hostId: "g_b" } })).toEqual({
      ...VIEW,
      players,
      hostId: "g_b",
    });
  });

  it("welcome 전의 patch와 그 밖의 메시지는 상태를 바꾸지 않는다", () => {
    expect(applyServerMsg(null, { t: "state", patch: { hostId: "g_b" } })).toBeNull();
    expect(applyServerMsg(VIEW, { t: "pong", c: 1, s: 2 })).toBe(VIEW);
  });
});

describe("useRoomStore", () => {
  beforeEach(() => useRoomStore.getState().reset());

  it("welcome으로 나와 방 상태를 정하고, 동작 거부(notHost·badSettings)만 기록한다", () => {
    const { receive } = useRoomStore.getState();
    receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
    receive({ t: "error", code: "badSettings" });
    expect(useRoomStore.getState()).toMatchObject({
      me: "g_a",
      view: VIEW,
      rejected: "badSettings",
    });
    receive({ t: "error", code: "kicked" });
    expect(useRoomStore.getState().rejected).toBe("badSettings");
    useRoomStore.getState().clearRejected();
    expect(useRoomStore.getState().rejected).toBeNull();
  });

  it("closed 상태는 이유와 함께 둔다", () => {
    useRoomStore.getState().setStatus("closed", "kicked");
    expect(useRoomStore.getState()).toMatchObject({ status: "closed", reason: "kicked" });
    useRoomStore.getState().setStatus("open");
    expect(useRoomStore.getState().reason).toBeNull();
  });

  it("보낸 설정은 같은 patch가 오면 지우고, 중간 patch나 다른 메시지로는 지우지 않는다", () => {
    const store = useRoomStore.getState();
    store.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
    const first = { ...VIEW.settings, capacity: 2 };
    const second = { ...first, rounds: ["random", "random"] };
    store.proposeSettings(first);
    store.proposeSettings(second);
    // 첫 변경의 patch가 먼저 온다: 아직 두 번째가 남아 있다
    store.receive({ t: "state", patch: { settings: first } });
    expect(useRoomStore.getState().pendingSettings).toEqual(second);
    store.receive({ t: "state", patch: { players: VIEW.players } });
    expect(useRoomStore.getState().pendingSettings).toEqual(second);
    store.receive({ t: "state", patch: { settings: { ...second } } });
    expect(useRoomStore.getState().pendingSettings).toBeNull();
    expect(useRoomStore.getState().view?.settings).toEqual(second);
  });

  it("뺀 게임만 다른 patch로는 보낸 설정을 지우지 않는다 (M5-74)", () => {
    const store = useRoomStore.getState();
    store.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
    const next = { ...VIEW.settings, excluded: ["maze"] };
    store.proposeSettings(next);
    store.receive({ t: "state", patch: { settings: VIEW.settings } });
    expect(useRoomStore.getState().pendingSettings).toEqual(next);
    store.receive({ t: "state", patch: { settings: { ...next } } });
    expect(useRoomStore.getState().pendingSettings).toBeNull();
  });

  it("badSettings를 받으면 보낸 설정을 버리고 서버 값으로 돌아간다", () => {
    const store = useRoomStore.getState();
    store.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
    store.proposeSettings({ ...VIEW.settings, capacity: 2 });
    store.receive({ t: "error", code: "badSettings" });
    expect(useRoomStore.getState()).toMatchObject({
      pendingSettings: null,
      rejected: "badSettings",
    });
  });

  it("반응은 쌓았다가 REACTION_SHOW_MS 뒤 지우고, 최대 REACTION_MAX_SHOWN개까지만 둔다", () => {
    vi.useFakeTimers();
    try {
      const store = useRoomStore.getState();
      store.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
      store.receive({ t: "reaction", from: "g_b", e: "clap" });
      store.receive({ t: "reaction", from: "g_b", e: "clap" });
      const shown = useRoomStore.getState().reactions;
      expect(shown.map((r) => [r.from, r.e])).toEqual([
        ["g_b", "clap"],
        ["g_b", "clap"],
      ]);
      expect(shown[0]!.key).not.toBe(shown[1]!.key);
      expect(useRoomStore.getState().view).toBe(VIEW); // 방 상태는 그대로

      vi.advanceTimersByTime(REACTION_SHOW_MS - 1);
      expect(useRoomStore.getState().reactions).toHaveLength(2);
      vi.advanceTimersByTime(1);
      expect(useRoomStore.getState().reactions).toEqual([]);

      for (let i = 0; i < REACTION_MAX_SHOWN + 3; i++) {
        store.receive({ t: "reaction", from: `g_${i}`, e: "tease" });
      }
      const froms = useRoomStore.getState().reactions.map((r) => r.from);
      expect(froms).toHaveLength(REACTION_MAX_SHOWN);
      expect(froms[0]).toBe("g_3"); // 오래된 3개가 빠졌다
    } finally {
      vi.useRealTimers();
    }
  });
});

// M3-6: round·result·history. 서버는 데이터(round·result)를 먼저, 페이즈 patch를 나중에 보낸다 (ARCHITECTURE §6.2)
describe("경기 상태 보관", () => {
  const store = () => useRoomStore.getState();
  const welcome = () => store().receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: 0 });
  const roundMsg = (round: number, gameId = "gugudan") => ({
    t: "round" as const,
    round,
    gameId,
    gameVersion: 1,
    seed: 7 + round,
    difficulty: "normal",
    endsAt: 5000 + round,
  });
  const rank = (playerId: string, r: number, value: number) => ({ playerId, rank: r, value });
  const phase = (p: RoomView["phase"], endsAt: number | null = 1) =>
    store().receive({ t: "state", patch: { phase: p, endsAt } });

  beforeEach(() => {
    useRoomStore.getState().reset();
    welcome();
  });

  it("welcome 직후에는 라운드도 결과도 없다", () => {
    expect(store().round).toBeNull();
    expect(store().result).toBeNull();
    expect(store().history).toEqual([]);
  });

  it("round 메시지를 그대로 보관한다", () => {
    store().receive(roundMsg(1));
    expect(store().round).toEqual({
      round: 1,
      gameId: "gugudan",
      gameVersion: 1,
      seed: 8,
      difficulty: "normal",
      endsAt: 5001,
    });
  });

  it("라운드가 끝나면 그 기록을 history에 쌓는다", () => {
    store().receive(roundMsg(1));
    phase("countdown");
    phase("playing");
    store().receive({ t: "result", ranking: [rank("g_a", 1, 5)], scores: { g_a: 0 } });
    phase("roundResult");

    expect(store().result).toEqual({ ranking: [rank("g_a", 1, 5)], scores: { g_a: 0 } });
    expect(store().history).toEqual([
      { round: 1, gameId: "gugudan", ranking: [rank("g_a", 1, 5)] },
    ]);
  });

  it("라운드마다 history가 순서대로 쌓인다", () => {
    for (const r of [1, 2]) {
      store().receive(roundMsg(r, r === 1 ? "gugudan" : "left-right"));
      phase("countdown");
      phase("playing");
      store().receive({ t: "result", ranking: [rank("g_a", 1, r * 10)], scores: { g_a: 0 } });
      phase("roundResult");
    }
    expect(store().history.map((h) => [h.round, h.gameId])).toEqual([
      [1, "gugudan"],
      [2, "left-right"],
    ]);
  });

  it("최종 결과는 history를 늘리지 않고 result만 바꾼다", () => {
    store().receive(roundMsg(1));
    phase("playing");
    store().receive({ t: "result", ranking: [rank("g_a", 1, 5)], scores: { g_a: 0 } });
    phase("roundResult");
    store().receive({ t: "result", ranking: [rank("g_a", 1, 0)], scores: { g_a: 0 } });
    phase("final");

    expect(store().history).toHaveLength(1);
    expect(store().result!.ranking).toEqual([rank("g_a", 1, 0)]);
  });

  it("로비로 돌아오면 라운드·결과·기록을 모두 버린다", () => {
    store().receive(roundMsg(1));
    phase("playing");
    store().receive({ t: "result", ranking: [rank("g_a", 1, 5)], scores: { g_a: 0 } });
    phase("roundResult");
    phase("lobby", null);

    expect(store().round).toBeNull();
    expect(store().result).toBeNull();
    expect(store().history).toEqual([]);
  });

  it("재접속(welcome)하면 경기 상태를 비운다 (서버가 다시 보내 준다)", () => {
    store().receive(roundMsg(1));
    phase("playing");
    store().receive({ t: "result", ranking: [rank("g_a", 1, 5)], scores: { g_a: 0 } });
    phase("roundResult");
    welcome();

    expect(store().round).toBeNull();
    expect(store().history).toEqual([]);
  });
});
