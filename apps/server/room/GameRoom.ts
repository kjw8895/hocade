import {
  FEATURES,
  PROTOCOL_VERSION,
  normalizeRoomCode,
  parseClientMsg,
  selectableGames,
  type ErrorCode,
  type GameManifest,
  type ServerMsg,
} from "@hocade/shared";
import { games } from "@hocade/games";
import { DurableObject } from "cloudflare:workers";
import { ROOM_HUB_NAME } from "../RoomHub";
import { clientOf, type ClientInfo } from "../device";
import { createMatchLog, type MatchLog } from "../matchLog";
import { verifyTicket } from "../token";
import {
  RoomStateSchema,
  type EventHandler,
  type Player,
  type RoomContext,
  type RoomState,
} from "./context";
import { HELLO_TIMEOUT_MS, reject, rejectOldClient, rejectionFor, sendMsg } from "./handshake";
import { writeMetric } from "../metrics";
import * as lobby from "./lobby";
import * as match from "./match";
import { MAX_MESSAGE_CHARS, MessageLimiter, messageLimitFor, messageSize } from "./messageLimit";
import { Scheduler } from "./schedule";

const STATE_KEY = "state";

/**
 * 연결마다 붙여 두는 값 (Hibernation 뒤에도 남는다). code는 접속 주소의 방 코드, player는 hello 뒤의 신원,
 * client는 접속 요청으로 본 기기·나라(판 기록, SPEC M7-21·M7-22), at은 hello를 기다리는 연결의 접속 시각 (hello 마감, M7-17). 첫 메시지를 받았거나 닫은 연결은 at이 없어 마감 대상이 아니다.
 * hello 전에는 방 상태를 저장하지 않으므로, 아무도 들어오지 않은 방은 저장된 상태를 남기지 않는다
 * (hello 마감 예약 한 줄만 생겼다가 실행 뒤 지워진다)
 */
type Attachment = { code: string | null; player: Player | null; at?: number; client?: ClientInfo };
const DETACHED: Attachment = { code: null, player: null };

/** hello 마감 점검 예약. key가 없어 방마다 하나뿐이다 (M7-17) */
const HELLO_EVENT = "helloCheck";

/** 예약 kind → 처리 함수. 방 모듈이 내놓은 것을 모은다 (hello 마감은 연결 목록이 필요해 GameRoom이 직접 처리) */
const eventHandlers: Record<string, EventHandler> = { ...lobby.events, ...match.events };

/**
 * 방 1개 = 인스턴스 1개 (ARCHITECTURE §6.1). 연결, hello 티켓 확인, 메시지 분배, 저장·복구, 예약 실행만 한다.
 * 방 규칙은 lobby·match 모듈에 있다
 */
export class GameRoom extends DurableObject<Env> {
  private state: RoomState = lobby.initialState();
  private readonly scheduler: Scheduler;
  private readonly room: RoomContext;
  private readonly reactions = new lobby.ReactionLimiter();
  private readonly messages = new MessageLimiter();
  /** D1 판 기록. 쓰기를 한 줄로 세우고, 끝날 때까지 인스턴스가 살아 있게 waitUntil에 건다 */
  private readonly matchLog: MatchLog;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.scheduler = new Scheduler(ctx.storage);
    this.matchLog = createMatchLog(
      env.DB,
      () => ctx.id.toString(),
      (p) => ctx.waitUntil(p),
    );
    this.room = this.createContext();
    void ctx.blockConcurrencyWhile(() => this.restore());
  }

  /**
   * Storage에서 방 상태를 읽는다. Hibernation에서 깨어나면 연결이 그대로 남아 있고,
   * 배포 등으로 다시 시작하면 연결이 모두 끊겨 있으므로 connected를 지금 남은 연결에 맞춘다
   */
  private async restore(): Promise<void> {
    const stored = await this.ctx.storage.get(STATE_KEY);
    if (stored === undefined) return;
    const parsed = RoomStateSchema.safeParse(stored);
    if (!parsed.success) {
      console.error("room state unreadable, starting fresh");
      return;
    }
    this.state = parsed.data;
    await lobby.reconcile(this.room, this.room.live());
  }

  /** Worker가 /ws/:code 업그레이드 요청을 넘긴다 (코드가 이 방으로 조회된 뒤) */
  override async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 });
    }
    const code = normalizeRoomCode(new URL(request.url).pathname.split("/")[2] ?? "");
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    const client = clientOf(request.headers.get("User-Agent"), request.cf?.country);
    pair[1].serializeAttachment({
      code,
      player: null,
      at: Date.now(),
      client,
    } satisfies Attachment);
    // 이미 걸려 있으면 그대로 둔다: 새 연결마다 다시 걸면 먼저 온 연결의 마감이 계속 밀린다
    if (!this.scheduler.has(HELLO_EVENT)) {
      await this.scheduler.add(Date.now() + HELLO_TIMEOUT_MS, { kind: HELLO_EVENT });
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  /** 연결당 메시지 한도: 경기 중이면 이번 라운드 게임의 전송 빈도에 맞춘다 (각자 진행형만 snapshotRate가 있다) */
  private messageLimit(): number {
    const id = this.state.match?.gameId;
    const manifest: GameManifest | undefined =
      id === undefined ? undefined : games[id as keyof typeof games]?.manifest;
    return messageLimitFor(manifest?.snapshotRate);
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    // 크기·빈도 제한은 hello 전 연결에도 건다: 큰 메시지를 파싱하기 전에, 메시지를 처리하기 전에 막는다 (SPEC Q76)
    if (
      messageSize(raw) > MAX_MESSAGE_CHARS ||
      !this.messages.allow(ws, Date.now(), this.messageLimit())
    ) {
      return this.dropForAbuse(ws);
    }
    const player = playerOf(ws);
    if (!player) return this.authenticate(ws, raw);

    const msg = parseClientMsg(raw);
    if (!msg) return sendMsg(ws, { t: "error", code: "badMessage" });
    switch (msg.t) {
      case "hello":
        return; // 이미 확인된 연결
      case "ping":
        return sendMsg(ws, { t: "pong", c: msg.c, s: Date.now() });
      case "start":
      case "rematch":
        return match.control(this.room, player, msg);
      case "answer":
      case "input":
        return match.handle(this.room, player, msg);
      case "react":
        // 꺼져 있으면 스키마는 그대로 두고 메시지만 버린다 (M2-18). 구버전 클라이언트가 보내도 끊지 않는다
        if (!FEATURES.reactions) return;
        if (this.reactions.allow(ws, Date.now())) lobby.react(this.room, player, msg.e);
        return;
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
      if (kind === HELLO_EVENT) return this.closeSilentSockets();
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
   * 첫 메시지는 유효한 티켓을 가진 hello여야 한다. 아니면 error를 보내고 끊는다.
   * 아무것도 보내지 않는 연결은 HELLO_TIMEOUT_MS 뒤 hello 마감 점검이 닫는다 ({@link closeSilentSockets}).
   * 티켓 검증(crypto)은 저장소 작업이 아니라 다른 메시지가 끼어들 수 있으므로, 검증하는 동안 다른 이벤트를 막는다.
   * 그래서 hello 바로 뒤에 보낸 메시지도 확인된 연결로 처리된다
   */
  private async authenticate(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    // 첫 메시지로 들어오거나 닫히거나 둘 중 하나로 끝나므로 hello 마감 대상에서 뺀다 (at을 지운다)
    const { code: attachedCode, client } = attachmentOf(ws);
    ws.serializeAttachment({ code: attachedCode, player: null, client } satisfies Attachment);
    // 더 기다리는 연결이 없으면 점검을 지운다 (마감에 헛되이 깨어나지 않게)
    if (this.firstWaitingAt() === null) await this.scheduler.cancel(HELLO_EVENT);
    const msg = parseClientMsg(raw);
    if (msg?.t !== "hello") return reject(ws, rejectionFor(raw));
    if (msg.v !== PROTOCOL_VERSION) return rejectOldClient(ws);
    const secret = this.env.AUTH_SECRET;
    const player = await this.ctx.blockConcurrencyWhile(async () => {
      if (!secret) return null;
      const identity = await verifyTicket(secret, msg.ticket, this.ctx.id.toString(), Date.now());
      if (!identity) return null;
      const { code } = attachmentOf(ws);
      // 첫 입장: 접속 주소의 코드가 지금 이 방에 묶여 있는지 RoomHub에서 확인하고 만료를 푼다 (SPEC Q27, M7-18).
      // 정리된 방에 아직 유효한 티켓으로 온 연결, 다른 방의 코드로 온 연결은 여기서 거부된다
      if (!this.state.activated && !(code && (await this.activateCode(code)))) return null;
      // 같은 참가자의 이전 연결(다른 창, 끊긴 줄 모르는 연결)은 닫고 새 연결이 자리를 차지한다 (SPEC Q38)
      this.rejectPlayer(identity.playerId, "replaced");
      const seated: Player = { ...identity, client };
      ws.serializeAttachment({ code, player: seated, client } satisfies Attachment);
      this.state.code ??= code; // 첫 입장 때 정해지고 join의 save로 저장된다
      return seated;
    });
    if (!player) return reject(ws, "badTicket");
    await lobby.join(this.room, player);
    // 경기 중 재접속이면 welcome만으로는 지금 라운드(결과 중이면 그 순위도)를 알 수 없다 (M3-12, M5-62)
    match.resendRound(this.room, player);
  }

  private createContext(): RoomContext {
    const currentState = () => this.state;
    return {
      get state() {
        return currentState();
      },
      // 방 경기에 나오는 게임(modes에 "room")만 로비 선택지·무작위 후보에 넣는다 (SPEC M10-49)
      games: selectableGames(games),
      send: (to, msg) => {
        for (const { ws, player } of this.players()) if (player.playerId === to) sendMsg(ws, msg);
      },
      broadcast: (msg: ServerMsg, except) => {
        // 자리가 없는 대기자(경기 중 입장, SPEC Q7)는 빼고 보낸다. 관전이 아니므로 경기 내용을 흘리지 않는다
        for (const { ws, player } of this.players())
          if (player.playerId !== except && this.isSeated(player)) sendMsg(ws, msg);
      },
      waiting: () =>
        this.players()
          .filter(({ player }) => !this.isSeated(player))
          .map(({ player }) => player),
      live: () => new Set(this.players().map(({ player }) => player.playerId)),
      reject: (to, code) => this.rejectPlayer(to, code),
      closeRoom: () => this.closeRoom(),
      schedule: (at, event) => this.scheduler.add(at, event),
      cancel: (kind, key) => this.scheduler.cancel(kind, key),
      save: () => this.save(),
      metric: (m) => writeMetric(this.env.METRICS, m),
      matchLog: this.matchLog,
    };
  }

  private isSeated(player: Player): boolean {
    return this.state.players.some((p) => p.id === player.playerId);
  }

  /** hello를 마친 연결 */
  private players(): { ws: WebSocket; player: Player }[] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const player = playerOf(ws);
      return player ? [{ ws, player }] : [];
    });
  }

  /**
   * playerId의 연결에 error를 보내고 닫는다. 닫기 전에 신원을 떼어 두어, 뒤따르는 close 이벤트가
   * 로비의 끊김 처리(자리의 connected 끄기)로 이어지지 않게 한다
   */
  private rejectPlayer(playerId: string, code: ErrorCode): void {
    for (const { ws, player } of this.players()) {
      if (player.playerId !== playerId) continue;
      ws.serializeAttachment(DETACHED);
      reject(ws, code);
    }
  }

  /** 저장된 방 상태·예약을 지우고 코드를 해제한다. 이 뒤로 이 방 ID는 다시 쓰이지 않는다 (RoomHub가 새 코드마다 새 ID를 만든다) */
  private async closeRoom(): Promise<void> {
    const code = this.state.code;
    this.state = lobby.initialState();
    await this.ctx.storage.deleteAll();
    this.scheduler.ensureTable();
    // 예약을 모두 지웠으므로, 아직 hello를 기다리는 연결이 있으면 마감 점검을 다시 건다
    await this.scheduleHelloCheck();
    if (code) await this.hub().release(code, this.ctx.id.toString());
  }

  /**
   * 크기·빈도 제한을 넘은 연결: badMessage를 보내고 닫는다 (SPEC Q76). 자리가 있으면 끊긴 것으로 처리해
   * 재접속 유예를 바로 시작한다 — 서버가 닫은 연결의 close 이벤트에 기대지 않도록 신원을 먼저 뗀다
   */
  private async dropForAbuse(ws: WebSocket): Promise<void> {
    const player = playerOf(ws);
    ws.serializeAttachment(DETACHED);
    reject(ws, "badMessage");
    if (player) await lobby.disconnect(this.room, player);
  }

  /**
   * hello 마감 점검 (SPEC Q77, M7-17): 접속한 지 HELLO_TIMEOUT_MS가 지나도록 hello를 마치지 못한 연결을
   * badTicket으로 닫고, 아직 기다리는 연결이 있으면 그중 가장 이른 마감에 다시 건다
   */
  private async closeSilentSockets(): Promise<void> {
    const deadline = Date.now() - HELLO_TIMEOUT_MS;
    for (const ws of this.ctx.getWebSockets()) {
      const { player, at } = attachmentOf(ws);
      if (!player && at !== undefined && at <= deadline) {
        ws.serializeAttachment(DETACHED);
        reject(ws, "badTicket");
      }
    }
    await this.scheduleHelloCheck();
  }

  /** hello를 기다리는 연결 중 가장 먼저 온 것의 마감에 점검을 건다. 없으면 걸지 않는다 */
  private async scheduleHelloCheck(): Promise<void> {
    const first = this.firstWaitingAt();
    if (first !== null) {
      await this.scheduler.add(first + HELLO_TIMEOUT_MS, { kind: HELLO_EVENT });
    }
  }

  /** 마감이 남은, hello를 기다리는 연결 중 가장 먼저 온 것의 접속 시각. 없으면 null */
  private firstWaitingAt(): number | null {
    const deadline = Date.now() - HELLO_TIMEOUT_MS;
    let first: number | null = null;
    for (const ws of this.ctx.getWebSockets()) {
      const { player, at } = attachmentOf(ws);
      if (player || at === undefined || at <= deadline) continue;
      first = Math.min(first ?? at, at);
    }
    return first;
  }

  /** 코드가 이 방에 묶여 있으면 만료를 풀고 true (SPEC Q27, M7-18) */
  private activateCode(code: string): Promise<boolean> {
    return this.hub().activate(code, this.ctx.id.toString());
  }

  private hub() {
    return this.env.ROOM_HUB.getByName(ROOM_HUB_NAME);
  }

  private async save(): Promise<void> {
    await this.ctx.storage.put(STATE_KEY, this.state);
  }
}

function attachmentOf(ws: WebSocket): Attachment {
  return (ws.deserializeAttachment() as Attachment | null) ?? DETACHED;
}

function playerOf(ws: WebSocket): Player | null {
  return attachmentOf(ws).player;
}
