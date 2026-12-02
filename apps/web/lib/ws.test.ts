import { PROTOCOL_VERSION } from "@hocade/shared";
import { describe, expect, it, vi } from "vitest";
import {
  CLOCK_SYNC_PINGS,
  bestOffset,
  clockSample,
  connectRoom,
  readTicketResponse,
  type CloseReason,
  type ConnectionStatus,
} from "./ws";

/** 테스트용 WebSocket. 서버 쪽 동작은 테스트가 open·receive·drop으로 흉내 낸다 */
class FakeSocket extends EventTarget {
  static instances: FakeSocket[] = [];
  readyState = 0;
  binaryType = "blob";
  sent: Record<string, unknown>[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000, reason = "") {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }
  open() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  receive(msg: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(msg) }));
  }
  /** 네트워크가 끊긴 것처럼 닫힌다 */
  drop() {
    this.close(1006, "");
  }
}

const VIEW = {
  code: "K7QM",
  phase: "lobby",
  endsAt: null,
  hostId: "g_a",
  players: [{ id: "g_a", nickname: "A", index: 0, connected: true }],
  settings: { capacity: 12, rounds: ["random"], difficulty: "normal", excluded: [] },
};

type FetchResult = Response | Error;

/** connectRoom을 가짜 의존성으로 띄운다. 티켓 응답은 tickets 순서대로, 다 쓰면 t1, t2 … 를 준다 */
function setup(tickets: FetchResult[] = []) {
  FakeSocket.instances = [];
  let clock = 1_000_000;
  let issued = 0;
  const statuses: [ConnectionStatus, CloseReason | undefined][] = [];
  const messages: unknown[] = [];
  const fetchCalls: { url: string; body: unknown }[] = [];
  /** 재접속 대기(Q78)로 부른 sleep 시간. 테스트에서는 기다리지 않고 바로 넘어간다 */
  const sleeps: number[] = [];
  let sleepGate: Promise<void> = Promise.resolve();
  const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
    fetchCalls.push({ url, body: JSON.parse(String(init?.body)) });
    const next = tickets.shift();
    if (next instanceof Error) throw next;
    return next ?? Response.json({ ticket: `t${++issued}`, exp: 0 });
  });
  const conn = connectRoom({
    code: "K7QM",
    nickname: "앨리스",
    build: "test",
    onMessage: (m) => messages.push(m),
    onStatus: (s, r) => statuses.push([s, r]),
    deps: {
      origin: "https://hocade.test",
      fetch: fetchFn as unknown as typeof fetch,
      WebSocket: FakeSocket,
      now: () => clock,
      guestToken: async () => "guest-token",
      reconnectDelay: { min: 1, max: 5, grow: 1 },
      random: () => 0.5,
      sleep: (ms) => {
        sleeps.push(ms);
        return sleepGate;
      },
    },
  });
  return {
    conn,
    statuses,
    messages,
    fetchCalls,
    sleeps,
    /** 다음 sleep들을 release()를 부를 때까지 멈춰 둔다 */
    holdSleep: () => {
      let release!: () => void;
      sleepGate = new Promise((resolve) => (release = resolve));
      return release;
    },
    advance: (ms: number) => (clock += ms),
    now: () => clock,
    /** n번째(0부터) 소켓이 만들어질 때까지 */
    socket: (n: number) =>
      vi.waitFor(() => {
        const s = FakeSocket.instances[n];
        if (!s) throw new Error(`socket #${n} not yet`);
        return s;
      }),
  };
}

const status = (t: ReturnType<typeof setup>) => t.statuses.at(-1);

describe("clockSample / bestOffset", () => {
  it("서버가 왕복의 가운데에서 답했다고 보고 오차를 계산한다", () => {
    // 100에 보내 140에 받음, 서버 시각 5120 → 가운데(120) 기준 +5000
    expect(clockSample(100, 5120, 140)).toEqual({ offset: 5000, rtt: 40 });
  });

  it("왕복이 가장 짧은 표본의 오차를 쓴다", () => {
    expect(bestOffset([])).toBeNull();
    expect(
      bestOffset([
        { offset: 10, rtt: 80 },
        { offset: 3, rtt: 20 },
        { offset: 7, rtt: 50 },
      ]),
    ).toBe(3);
  });
});

describe("readTicketResponse", () => {
  it.each([
    [Response.json({ ticket: "abc", exp: 1 }), { ticket: "abc" }],
    [Response.json({ ticket: "abc", exp: 1, roomId: "r1" }), { ticket: "abc", roomId: "r1" }],
    [Response.json({ ticket: "abc", exp: 1, roomId: 7 }), { ticket: "abc" }],
    [Response.json({ error: "room_not_found" }, { status: 404 }), { terminal: "roomNotFound" }],
    [Response.json({ error: "bad_nickname" }, { status: 400 }), { terminal: "badNickname" }],
    [Response.json({ error: "bad_guest_token" }, { status: 401 }), { terminal: "badGuest" }],
    [Response.json({ error: "rate_limited" }, { status: 429 }), { retry: true }],
    [new Response("oops", { status: 500 }), { retry: true }],
    [new Response("not json", { status: 200 }), { retry: true }],
  ])("%#", async (res, expected) => {
    expect(await readTicketResponse(res)).toEqual(expected);
  });
});

describe("connectRoom", () => {
  it("티켓을 받아 접속하고 hello를 보낸 뒤, welcome을 받으면 open + 시간 동기화 ping 3회", async () => {
    const t = setup();
    const ws = await t.socket(0);
    expect(ws.url).toBe("wss://hocade.test/ws/K7QM");
    expect(t.fetchCalls[0]).toEqual({
      url: "https://hocade.test/api/rooms/K7QM/ticket",
      body: { guestToken: "guest-token", nickname: "앨리스" },
    });
    expect(status(t)).toEqual(["connecting", undefined]);

    ws.open();
    expect(ws.sent).toEqual([
      { t: "hello", v: PROTOCOL_VERSION, ticket: "t1", client: { platform: "web", build: "test" } },
    ]);

    ws.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() + 5000 });
    expect(status(t)).toEqual(["open", undefined]);
    expect(t.messages).toEqual([expect.objectContaining({ t: "welcome" })]);
    expect(t.conn.serverNow() - t.now()).toBe(5000);

    // pong을 받을 때마다 다음 ping. 왕복이 가장 짧은 표본의 오차를 쓴다
    const rtts = [40, 10, 30];
    for (const rtt of rtts) {
      const ping = ws.sent.at(-1) as { t: string; c: number };
      expect(ping.t).toBe("ping");
      t.advance(rtt);
      ws.receive({ t: "pong", c: ping.c, s: ping.c + rtt / 2 + 7000 });
    }
    expect(ws.sent.filter((m) => m.t === "ping")).toHaveLength(CLOCK_SYNC_PINGS);
    expect(t.conn.serverNow() - t.now()).toBe(7000);
    expect(t.messages).toHaveLength(1); // pong은 앱으로 넘기지 않는다
  });

  it("welcome 전에는 앱 메시지를 보내지 않고, 뒤에는 보낸다", async () => {
    const t = setup();
    const ws = await t.socket(0);
    ws.open();
    expect(t.conn.send({ t: "start" })).toBe(false);
    ws.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });
    expect(t.conn.send({ t: "kick", target: "g_b" })).toBe(true);
    expect(ws.sent.map((m) => m.t)).toEqual(["hello", "ping", "kick"]);
  });

  it("끊기면 reconnecting, 새 티켓으로 다시 붙어 hello를 보내고 welcome을 받으면 open", async () => {
    const t = setup();
    const first = await t.socket(0);
    first.open();
    first.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });

    first.drop();
    expect(status(t)).toEqual(["reconnecting", undefined]);
    const second = await t.socket(1);
    second.open();
    expect(second.sent[0]).toMatchObject({ t: "hello", ticket: "t2" });
    second.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });
    expect(status(t)).toEqual(["open", undefined]);
    expect(t.statuses.map(([s]) => s)).toEqual(["connecting", "open", "reconnecting", "open"]);
  });

  it("처음 접속은 기다리지 않고, 재접속은 티켓 요청 전에 0~3초 무작위로 기다린다 (Q78)", async () => {
    const t = setup();
    const first = await t.socket(0);
    expect(t.sleeps).toEqual([]);
    first.open();
    first.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });

    const release = t.holdSleep();
    first.drop();
    await vi.waitFor(() => expect(t.sleeps).toEqual([1500])); // random 0.5 × 3000
    expect(t.fetchCalls).toHaveLength(1); // 기다리는 동안은 티켓을 받지 않는다
    release();
    await t.socket(1);
    expect(t.fetchCalls).toHaveLength(2);
  });

  it("재접속을 기다리는 동안 close()하면 티켓을 받지 않고 다시 붙지 않는다", async () => {
    const t = setup();
    const first = await t.socket(0);
    first.open();
    first.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });
    const release = t.holdSleep();
    first.drop();
    await vi.waitFor(() => expect(t.sleeps).toHaveLength(1));
    t.conn.close();
    release();
    await new Promise((r) => setTimeout(r, 30));
    expect(t.fetchCalls).toHaveLength(1);
    expect(FakeSocket.instances).toHaveLength(1);
    expect(status(t)).toEqual(["closed", "closedByClient"]);
  });

  it("티켓 응답에 roomId가 있으면 /ws/:code?room=으로 붙는다 (M7-16)", async () => {
    const t = setup([Response.json({ ticket: "t1", exp: 0, roomId: "abc/123" })]);
    const ws = await t.socket(0);
    expect(ws.url).toBe("wss://hocade.test/ws/K7QM?room=abc%2F123");
  });

  it("오프라인 등으로 티켓을 못 받으면 다시 시도한다", async () => {
    const t = setup([new TypeError("Failed to fetch"), Response.json({}, { status: 429 })]);
    const ws = await t.socket(0);
    expect(t.fetchCalls).toHaveLength(3);
    expect(status(t)).toEqual(["connecting", undefined]);
    ws.open();
    expect(ws.sent[0]).toMatchObject({ t: "hello", ticket: "t1" });
  });

  it.each(["kicked", "replaced", "roomFull"] as const)(
    "error{%s}를 받으면 앱에 넘기고, 연결이 닫히면 다시 붙지 않는다",
    async (code) => {
      const t = setup();
      const ws = await t.socket(0);
      ws.open();
      ws.receive({ t: "error", code });
      ws.close(1008, code);
      expect(status(t)).toEqual(["closed", code]);
      expect(t.messages).toEqual([{ t: "error", code }]);
      await new Promise((r) => setTimeout(r, 30));
      expect(FakeSocket.instances).toHaveLength(1);
    },
  );

  it("upgradeRequired(프로토콜 버전이 다름)를 받으면 다시 붙지 않고 새로고침 안내로 끝낸다", async () => {
    const t = setup();
    const ws = await t.socket(0);
    ws.open();
    ws.receive({ t: "upgradeRequired", minBuild: "2" });
    ws.close(1008, "upgradeRequired");
    expect(status(t)).toEqual(["closed", "upgradeRequired"]);
    await new Promise((r) => setTimeout(r, 30));
    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("badTicket은 다시 붙어 새 티켓을 받는다", async () => {
    const t = setup();
    const ws = await t.socket(0);
    ws.open();
    ws.receive({ t: "error", code: "badTicket" });
    ws.close(1008, "badTicket");
    const again = await t.socket(1);
    again.open();
    expect(again.sent[0]).toMatchObject({ t: "hello", ticket: "t2" });
  });

  it("방이 없으면(티켓 404) 소켓을 만들지 않고 closed(roomNotFound)", async () => {
    const t = setup([Response.json({ error: "room_not_found" }, { status: 404 })]);
    await vi.waitFor(() => expect(status(t)).toEqual(["closed", "roomNotFound"]));
    await new Promise((r) => setTimeout(r, 30));
    expect(FakeSocket.instances).toHaveLength(0);
    expect(t.fetchCalls).toHaveLength(1);
  });

  it("close()를 부르면 closed(closedByClient)이고 다시 붙지 않는다", async () => {
    const t = setup();
    const ws = await t.socket(0);
    ws.open();
    ws.receive({ t: "welcome", you: "g_a", state: VIEW, serverTime: t.now() });
    t.conn.close();
    expect(status(t)).toEqual(["closed", "closedByClient"]);
    expect(ws.readyState).toBe(3);
    await new Promise((r) => setTimeout(r, 30));
    expect(FakeSocket.instances).toHaveLength(1);
  });
});
