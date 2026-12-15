// 테스트용 WebSocket 클라이언트: /ws/:code 접속, 받은 메시지를 순서대로 읽기, 닫힘 기다리기
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { PROTOCOL_VERSION } from "@hocade/shared";
import { expect, type Mock, vi } from "vitest";
import type { MatchLog } from "../matchLog";
import type { Metric } from "../metrics";
import type { RoomContext } from "../room/context";
import type { GameRoom } from "../room/GameRoom";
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

/** WebSocket 접속. 받은 메시지와 닫힘을 기록한다. userAgent는 판 기록의 기기 판단용 (SPEC M7-21) */
/** country·colo는 Cloudflare가 붙이는 request.cf.country·colo 흉내 (판 기록 나라 SPEC M7-22, 이용 통계 엣지 SPEC M7-25). 없으면 cf를 넣지 않는다 */
export async function connect(
  code: string,
  roomId?: string,
  userAgent?: string,
  country?: string,
  colo?: string,
) {
  const query = roomId === undefined ? "" : `?room=${encodeURIComponent(roomId)}`;
  return open(
    await exports.default.fetch(`https://hocade.test/ws/${code}${query}`, {
      headers: { Upgrade: "websocket", ...(userAgent ? { "User-Agent": userAgent } : {}) },
      ...(country || colo
        ? { cf: { ...(country ? { country } : {}), ...(colo ? { colo } : {}) } }
        : {}),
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
export async function join(
  code: string,
  roomId: string,
  identity = guest("g_alice"),
  userAgent?: string,
  country?: string,
  colo?: string,
) {
  const c = await connect(code, undefined, userAgent, country, colo);
  c.send(hello(await ticketFor(roomId, identity)));
  return c;
}

/**
 * 방 안의 이용 통계(RoomContext.metric, SPEC M7-2)를 가짜 함수로 바꾸고 돌려준다. 바꾼 뒤에 나간 이벤트만 기록된다.
 * 테스트와 DO가 같은 isolate라 돌려받은 함수로 호출을 볼 수 있다. DO가 다시 시작하면 원래 함수로 돌아간다
 */
export function spyMetrics(roomId: string): Promise<Mock<(m: Metric) => void>> {
  return runInDurableObject(roomStub(roomId), (room: GameRoom) => {
    const fn = vi.fn<(m: Metric) => void>();
    (room as unknown as { room: RoomContext }).room.metric = fn;
    return fn;
  });
}

/**
 * 방 안의 D1 판 기록(RoomContext.matchLog, SPEC M7-21)을 가짜 함수로 바꾸고 돌려준다. spyMetrics와 같은 방식이다
 */
export function spyMatchLog(roomId: string): Promise<{ [K in keyof MatchLog]: Mock<MatchLog[K]> }> {
  return runInDurableObject(roomStub(roomId), (room: GameRoom) => {
    const fake = {
      start: vi.fn<MatchLog["start"]>(),
      round: vi.fn<MatchLog["round"]>(),
      roundResult: vi.fn<MatchLog["roundResult"]>(),
      playerLeft: vi.fn<MatchLog["playerLeft"]>(),
      finish: vi.fn<MatchLog["finish"]>(),
      abandon: vi.fn<MatchLog["abandon"]>(),
    };
    (room as unknown as { room: { matchLog: MatchLog } }).room.matchLog = fake;
    return fake;
  });
}
