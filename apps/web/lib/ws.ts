// 방 WebSocket 연결 (ARCHITECTURE §9.3, §11.1). PartySocket(ReconnectingWebSocket)으로 끊기면 다시 붙고,
// 붙을 때마다 새 접속 티켓을 받아 hello를 보낸다. 시간 동기화는 접속 때 ping 3회 + 필요할 때 syncClock() (SPEC Q40)
import {
  PROTOCOL_VERSION,
  parseServerMsg,
  type ClientMsg,
  type ErrorCode,
  type ServerMsg,
} from "@hocade/shared";
import ReconnectingWebSocket from "partysocket/ws";
import { ensureGuest } from "./guest";

/** connecting: 처음 붙는 중 · open: welcome을 받음 · reconnecting: 끊겨서 다시 붙는 중 · closed: 끝 (다시 붙지 않음) */
export type ConnectionStatus = "connecting" | "open" | "reconnecting" | "closed";

/**
 * 다시 붙지 않고 끝난 이유. 서버가 보낸 error 코드(kicked·replaced·roomFull) 또는 티켓 발급 거부.
 * closedByClient는 close()를 부른 경우
 */
export type CloseReason =
  | Extract<ErrorCode, "kicked" | "replaced" | "roomFull">
  | "upgradeRequired"
  | "roomNotFound"
  | "badNickname"
  | "badGuest"
  | "closedByClient";

/** 받으면 다시 붙지 않는 error 코드. badTicket은 다시 붙어 새 티켓을 받는다 (방이 사라졌으면 티켓 발급이 404로 끝낸다) */
const TERMINAL_ERRORS: ReadonlySet<ErrorCode> = new Set(["kicked", "replaced", "roomFull"]);

/** 앱이 보내는 메시지. hello·ping은 이 모듈이 보낸다 */
export type AppMsg = Exclude<ClientMsg, { t: "hello" | "ping" }>;

/** 접속 때 시간 동기화 ping 횟수 (SPEC Q40) */
export const CLOCK_SYNC_PINGS = 3;
/** 다시 붙기 전 기다리는 시간: 1초에서 시작해 1.5배씩, 최대 10초 (SPEC Q40) */
export const RECONNECT_DELAY = { min: 1000, max: 10_000, grow: 1.5 } as const;
/**
 * 재접속마다 티켓을 받기 전에 0~이 값 사이에서 무작위로 더 기다린다 (SPEC Q78, M7-16).
 * PartySocket은 첫 재시도를 지연 0으로 하고 무작위성이 없어, 배포로 모든 연결이 함께 끊기면
 * 전부 같은 순간에 RoomHub(전역 인스턴스 하나)로 몰린다. 처음 접속은 기다리지 않는다
 */
export const RECONNECT_JITTER_MS = 3000;

export interface RoomConnectionOptions {
  code: string;
  nickname: string;
  /** welcome·state 등 서버 메시지. pong은 이 모듈이 처리한다 */
  onMessage: (msg: ServerMsg) => void;
  onStatus?: (status: ConnectionStatus, reason?: CloseReason) => void;
  /** 클라이언트 빌드 이름 (hello.client.build) */
  build?: string;
  deps?: Partial<Deps>;
}

export interface RoomConnection {
  /** welcome을 받은 뒤에만 보낸다. 연결이 없으면 버리고 false */
  send(msg: AppMsg): boolean;
  /** 시간 오차를 다시 잰다 (라운드 시작 등) */
  syncClock(): void;
  /** 서버 시각 추정값 (ms) */
  serverNow(): number;
  close(): void;
}

interface Deps {
  /** http(s) 주소. ws 주소도 여기서 만든다 */
  origin: string;
  fetch: typeof fetch;
  WebSocket: unknown;
  now: () => number;
  guestToken: () => Promise<string>;
  reconnectDelay: { min: number; max: number; grow: number };
  /** 0 이상 1 미만 (재접속 대기, Q78) */
  random: () => number;
  sleep: (ms: number) => Promise<void>;
}

/** 넘겨받지 않은 의존성만 브라우저 값으로 채운다 (테스트는 window 없이 돈다) */
function withBrowserDeps(d: Partial<Deps> = {}): Deps {
  return {
    origin: d.origin ?? window.location.origin,
    fetch: d.fetch ?? ((...args) => fetch(...args)),
    WebSocket: d.WebSocket ?? window.WebSocket,
    now: d.now ?? (() => Date.now()),
    guestToken: d.guestToken ?? (async () => (await ensureGuest()).token),
    reconnectDelay: d.reconnectDelay ?? RECONNECT_DELAY,
    random: d.random ?? Math.random,
    sleep: d.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  };
}

// ── 시간 동기화 ───────────────────────────────────────

export interface ClockSample {
  /** 서버 시각 - 클라이언트 시각 (ms) */
  offset: number;
  /** 왕복 시간 (ms) */
  rtt: number;
}

/** ping을 c에 보내 서버 시각 s가 담긴 pong을 now에 받았을 때. 서버가 왕복의 가운데에서 답했다고 본다 */
export function clockSample(c: number, s: number, now: number): ClockSample {
  return { offset: s - (c + now) / 2, rtt: now - c };
}

/** 왕복이 가장 짧은 표본이 가장 정확하다 */
export function bestOffset(samples: readonly ClockSample[]): number | null {
  if (samples.length === 0) return null;
  return samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
}

// ── 티켓 ─────────────────────────────────────────────

/** roomId가 있으면 /ws/:code?room=으로 RoomHub를 거치지 않고 붙는다 (M7-16). 이전 서버는 주지 않는다 */
export type TicketResult =
  { ticket: string; roomId?: string } | { terminal: CloseReason } | { retry: true };

/** 티켓 발급 응답 해석. 방이 없거나 닉네임·게스트 토큰이 틀리면 다시 시도해도 같으므로 끝낸다 */
export async function readTicketResponse(res: Response): Promise<TicketResult> {
  if (res.ok) {
    const body = (await res.json().catch(() => null)) as {
      ticket?: unknown;
      roomId?: unknown;
    } | null;
    if (typeof body?.ticket !== "string") return { retry: true };
    return typeof body.roomId === "string"
      ? { ticket: body.ticket, roomId: body.roomId }
      : { ticket: body.ticket };
  }
  if (res.status === 404) return { terminal: "roomNotFound" };
  if (res.status === 400) return { terminal: "badNickname" };
  if (res.status === 401) return { terminal: "badGuest" };
  return { retry: true }; // 429 요청 제한, 5xx
}

// ── 연결 ─────────────────────────────────────────────

class TerminalError extends Error {}

export function connectRoom(options: RoomConnectionOptions): RoomConnection {
  const deps = withBrowserDeps(options.deps);
  const { code, nickname, onMessage } = options;
  const build = options.build ?? "dev";

  let ticket: string | null = null;
  let joined = false;
  let everJoined = false;
  let terminal: CloseReason | null = null;
  let status: ConnectionStatus | null = null;
  let offset = 0;
  let samples: ClockSample[] = [];
  let pingsLeft = 0;

  const setStatus = (next: ConnectionStatus) => {
    if (status === next) return;
    status = next;
    options.onStatus?.(next, next === "closed" ? (terminal ?? undefined) : undefined);
  };

  const finish = (reason: CloseReason) => {
    terminal ??= reason;
    rws.close(1000, reason);
    setStatus("closed");
  };

  /** 붙기 직전마다 불린다: 새 티켓을 받아 두고 ws 주소를 돌려준다 */
  const nextUrl = async (): Promise<string> => {
    setStatus(everJoined ? "reconnecting" : "connecting");
    // 재접속이면 무작위로 조금 기다렸다 붙는다: 배포로 다 같이 끊겨도 한꺼번에 몰리지 않게 (Q78)
    if (everJoined) {
      await deps.sleep(deps.random() * RECONNECT_JITTER_MS);
      if (terminal) throw new TerminalError(terminal); // 기다리는 동안 close()
    }
    let result: TicketResult;
    try {
      const res = await deps.fetch(`${deps.origin}/api/rooms/${code}/ticket`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ guestToken: await deps.guestToken(), nickname }),
      });
      result = await readTicketResponse(res);
    } catch {
      result = { retry: true }; // 오프라인 등
    }
    if ("terminal" in result) {
      finish(result.terminal);
      throw new TerminalError(result.terminal);
    }
    if ("retry" in result) throw new Error("ticket unavailable");
    ticket = result.ticket;
    const room = result.roomId === undefined ? "" : `?room=${encodeURIComponent(result.roomId)}`;
    return `${deps.origin.replace(/^http/, "ws")}/ws/${code}${room}`;
  };

  const rws = new ReconnectingWebSocket(nextUrl, null, {
    WebSocket: deps.WebSocket,
    // 열리기 전에 보낸 메시지를 쌓아 두면 hello보다 먼저 나가 서버가 끊는다. 쌓지 않고 버린다
    maxEnqueuedMessages: 0,
    minReconnectionDelay: deps.reconnectDelay.min,
    maxReconnectionDelay: deps.reconnectDelay.max,
    reconnectionDelayGrowFactor: deps.reconnectDelay.grow,
    shouldReconnectOnClose: () => terminal === null,
  });

  const rawSend = (msg: ClientMsg) => rws.send(JSON.stringify(msg));

  const sendPing = () => rawSend({ t: "ping", c: deps.now() });

  const syncClock = () => {
    if (!joined) return;
    samples = [];
    pingsLeft = CLOCK_SYNC_PINGS - 1;
    sendPing();
  };

  rws.addEventListener("open", () => {
    if (!ticket) return;
    rawSend({
      t: "hello",
      v: PROTOCOL_VERSION,
      ticket,
      client: { platform: "web", build },
    });
    ticket = null; // 한 번만 쓴다. 다시 붙을 때는 새로 받는다
  });

  rws.addEventListener("message", (event) => {
    const msg = parseServerMsg(event.data);
    if (!msg) return;
    switch (msg.t) {
      case "welcome":
        joined = true;
        everJoined = true;
        offset = msg.serverTime - deps.now(); // 첫 추정. ping 표본이 오면 바꾼다
        setStatus("open");
        onMessage(msg);
        syncClock();
        return;
      case "pong": {
        samples.push(clockSample(msg.c, msg.s, deps.now()));
        offset = bestOffset(samples) ?? offset;
        if (pingsLeft > 0) {
          pingsLeft--;
          sendPing();
        }
        return;
      }
      case "error":
        if (TERMINAL_ERRORS.has(msg.code)) terminal ??= msg.code as CloseReason;
        onMessage(msg);
        return;
      case "upgradeRequired":
        // 서버와 프로토콜 버전이 다르다: 다시 붙어도 같으므로 멈추고 새로고침을 안내한다
        terminal ??= "upgradeRequired";
        onMessage(msg);
        return;
      default:
        onMessage(msg);
    }
  });

  rws.addEventListener("close", () => {
    joined = false;
    pingsLeft = 0;
    if (terminal) setStatus("closed");
    else if (everJoined) setStatus("reconnecting");
  });

  return {
    send: (msg) => joined && rawSend(msg),
    syncClock,
    serverNow: () => deps.now() + offset,
    close: () => finish("closedByClient"),
  };
}
