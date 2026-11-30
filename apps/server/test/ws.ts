// 테스트용 WebSocket 클라이언트: /ws/:code 접속, 받은 메시지를 순서대로 읽기, 닫힘 기다리기
import { env, exports } from "cloudflare:workers";
import { PROTOCOL_VERSION } from "@hocade/shared";
import { expect } from "vitest";
import { ROOM_HUB_NAME } from "../RoomHub";
import { issueTicket, type TicketIdentity } from "../token";

export const TEST_SECRET = "test-only-auth-secret";
const CLIENT = { platform: "web", build: "test" } as const;

export async function newRoom() {
  return env.ROOM_HUB.getByName(ROOM_HUB_NAME).create();
}

export function roomStub(roomId: string) {
  return env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId));
}

export const guest = (playerId: string, nickname = playerId): TicketIdentity => ({
  playerId,
  kind: "guest",
  nickname,
});

export async function ticketFor(roomId: string, identity = guest("g_alice"), now = Date.now()) {
  return (await issueTicket(TEST_SECRET, identity, roomId, now)).ticket;
}

export const hello = (ticket: string, v: number = PROTOCOL_VERSION) => ({
  t: "hello",
  v,
  ticket,
  client: CLIENT,
});

export type Client = Awaited<ReturnType<typeof connect>>;

/** WebSocket 접속. 받은 메시지와 닫힘을 기록한다 */
export async function connect(code: string, roomId?: string) {
  const query = roomId === undefined ? "" : `?room=${encodeURIComponent(roomId)}`;
  return open(
    await exports.default.fetch(`https://hocade.test/ws/${code}${query}`, {
      headers: { Upgrade: "websocket" },
    }),
  );
}

/** Worker·RoomHub를 거치지 않고 GameRoom에 바로 접속한다. 접속 주소의 코드는 아무 값이나 넣을 수 있다 */
export async function connectDirect(roomId: string, code: string) {
  return open(
    await roomStub(roomId).fetch(`https://hocade.test/ws/${code}`, {
      headers: { Upgrade: "websocket" },
    }),
  );
}

async function open(res: Response) {
  expect(res.status).toBe(101);
  const ws = res.webSocket!;
  const received: unknown[] = [];
  const waiters: (() => void)[] = [];
  let closed: { code: number; reason: string } | null = null;
  let cursor = 0;
  const notify = () => waiters.splice(0).forEach((w) => w());
  ws.accept();
  ws.addEventListener("message", (e) => {
    received.push(JSON.parse(e.data as string));
    notify();
  });
  ws.addEventListener("close", (e) => {
    closed = { code: e.code, reason: e.reason };
    notify();
  });
  const waitFor = async <T>(check: () => T | null | undefined, what: string): Promise<T> => {
    const deadline = Date.now() + 3000;
    for (;;) {
      const value = check();
      if (value) return value;
      if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
      await new Promise<void>((resolve) => {
        waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  };
  return {
    ws,
    received,
    send: (msg: unknown) => ws.send(typeof msg === "string" ? msg : JSON.stringify(msg)),
    /** n번째(0부터) 메시지가 올 때까지 */
    message: (n: number) => waitFor(() => received[n], `message #${n}`),
    /** 아직 읽지 않은 다음 메시지 */
    next: async () => {
      const msg = await waitFor(() => received[cursor], `message #${cursor}`);
      cursor++;
      return msg as Record<string, unknown>;
    },
    closed: () => waitFor(() => closed, "close"),
    close: () => ws.close(1000, "bye"),
  };
}

/** 방 코드로 접속해 hello까지 보낸다 */
export async function join(code: string, roomId: string, identity = guest("g_alice")) {
  const c = await connect(code);
  c.send(hello(await ticketFor(roomId, identity)));
  return c;
}
