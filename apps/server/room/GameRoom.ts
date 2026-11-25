import { normalizeRoomCode, parseClientMsg, type ServerMsg } from "@hocade/shared";
import { DurableObject } from "cloudflare:workers";
import { verifyTicket } from "../token";
import type { EventHandler, Player, RoomContext, RoomState } from "./context";
import { reject, rejectionFor, sendMsg } from "./handshake";
import * as lobby from "./lobby";
import * as match from "./match";
import { Scheduler } from "./schedule";

const STATE_KEY = "state";

/** 연결마다 붙여 두는 값 (Hibernation 뒤에도 남는다). hello 전에는 null */
type Attachment = { player: Player } | null;

/** 예약 kind → 처리 함수. 방 모듈이 내놓은 것을 모은다 */
const eventHandlers: Record<string, EventHandler> = { ...lobby.events, ...match.events };

/**
 * 방 1개 = 인스턴스 1개 (ARCHITECTURE §6.1). 연결, hello 티켓 확인, 메시지 분배, 저장·복구, 예약 실행만 한다.
 * 방 규칙은 lobby·match 모듈에 있다
 */
export class GameRoom extends DurableObject<Env> {
  private state: RoomState = { code: null };
  private readonly scheduler: Scheduler;
  private readonly room: RoomContext;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.scheduler = new Scheduler(ctx.storage);
    this.room = this.createContext();
    void ctx.blockConcurrencyWhile(async () => {
      this.state = (await ctx.storage.get<RoomState>(STATE_KEY)) ?? { code: null };
    });
  }

  /** Worker가 /ws/:code 업그레이드 요청을 넘긴다 (코드가 이 방으로 조회된 뒤) */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const code = normalizeRoomCode(new URL(request.url).pathname.split("/")[2] ?? "");
    if (code && this.state.code === null) {
      this.state.code = code;
      await this.save();
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(null satisfies Attachment);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const player = playerOf(ws);
    if (!player) return this.authenticate(ws, raw);

    const msg = parseClientMsg(raw);
    if (!msg) return sendMsg(ws, { t: "error", code: "badMessage" });
    switch (msg.t) {
      case "hello":
        return; // 이미 확인된 연결
      case "ping":
        return sendMsg(ws, { t: "pong", c: msg.c, s: Date.now() });
      case "answer":
      case "input":
        return match.handle(this.room, player, msg);
      default:
        return lobby.handle(this.room, player, msg);
    }
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const player = playerOf(ws);
    if (player) await lobby.disconnect(this.room, player);
  }

  override async alarm(): Promise<void> {
    await this.scheduler.runDue(Date.now(), (kind, data) => {
      const handler = eventHandlers[kind];
      if (!handler) {
        // 이전 배포가 남긴, 지금 코드에 없는 예약
        console.warn(`unknown room event dropped: ${kind}`);
        return;
      }
      return handler(this.room, data);
    });
  }

  /**
   * 첫 메시지는 유효한 티켓을 가진 hello여야 한다. 아니면 error를 보내고 끊는다 (시간 제한 없음).
   * 티켓 검증(crypto)은 저장소 작업이 아니라 다른 메시지가 끼어들 수 있으므로, 검증하는 동안 다른 이벤트를 막는다.
   * 그래서 hello 바로 뒤에 보낸 메시지도 확인된 연결로 처리된다
   */
  private async authenticate(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    const msg = parseClientMsg(raw);
    if (msg?.t !== "hello") return reject(ws, rejectionFor(raw));
    const secret = this.env.AUTH_SECRET;
    const player = await this.ctx.blockConcurrencyWhile(async () => {
      if (!secret) return null;
      const identity = await verifyTicket(secret, msg.ticket, this.ctx.id.toString(), Date.now());
      if (identity) ws.serializeAttachment({ player: identity } satisfies Attachment);
      return identity;
    });
    if (!player) return reject(ws, "badTicket");
    await lobby.join(this.room, player);
  }

  private createContext(): RoomContext {
    const currentState = () => this.state;
    return {
      get state() {
        return currentState();
      },
      send: (to, msg) => {
        for (const { ws, player } of this.players()) if (player.playerId === to) sendMsg(ws, msg);
      },
      broadcast: (msg: ServerMsg, except) => {
        for (const { ws, player } of this.players())
          if (player.playerId !== except) sendMsg(ws, msg);
      },
      schedule: (at, event) => this.scheduler.add(at, event),
      cancel: (kind, key) => this.scheduler.cancel(kind, key),
      save: () => this.save(),
    };
  }

  /** hello를 마친 연결 */
  private players(): { ws: WebSocket; player: Player }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const player = playerOf(ws);
      return player ? [{ ws, player }] : [];
    });
  }

  private async save(): Promise<void> {
    await this.ctx.storage.put(STATE_KEY, this.state);
  }
}

function playerOf(ws: WebSocket): Player | null {
  return (ws.deserializeAttachment() as Attachment)?.player ?? null;
}
