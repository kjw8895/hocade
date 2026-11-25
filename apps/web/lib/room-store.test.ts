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
  settings: { capacity: 12, rounds: ["random", "random", "random"], difficulty: "normal" },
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
        store.receive({ t: "reaction", from: `g_${i}`, e: "like" });
      }
      const froms = useRoomStore.getState().reactions.map((r) => r.from);
      expect(froms).toHaveLength(REACTION_MAX_SHOWN);
      expect(froms[0]).toBe("g_3"); // 오래된 3개가 빠졌다
    } finally {
      vi.useRealTimers();
    }
  });
});
