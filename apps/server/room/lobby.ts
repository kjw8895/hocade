// 입장·퇴장(로비 나가기 포함)·강퇴·설정(정원 포함), 방장 위임, 재접속 유예, 이모지 반응 (ARCHITECTURE §6.1, §6.5).
// 경기 중 이탈은 따로 처리하지 않는다 — 입력 없는 참가자와 같고, 유예가 지나 자리가 빠지면
// 그 뒤 라운드의 참가자에 들어가지 않는다 (SPEC Q19). 경기 중 신규 입장은 대기시킨다 (SPEC Q7)
import {
  MAX_PLAYERS,
  RANDOM_GAME,
  REACTION_LIMIT,
  reactionsOpen,
  roomDifficultiesOf,
  type ClientMsg,
  type EmojiId,
  type GameRegistry,
  type RoomSettings,
  type RoomView,
} from "@hocade/shared";
import { z } from "zod";
import type { LeaveReason } from "../metrics";
import type { EventHandler, Player, RoomContext, RoomState } from "./context";

/**
 * 로비 모듈이 받는 메시지. 반응(react)은 페이즈와 상관없이 받으므로 따로 처리하고 ({@link react}),
 * 경기 시작·다시하기(start·rematch)는 match 모듈이 받는다
 */
export type LobbyMsg = Extract<ClientMsg, { t: "settings" | "kick" | "leave" }>;

/** 새 방 설정: 정원 12(Q12), 3라운드 모두 무작위(Q13·Q37), 난이도 normal(Q37), 뺀 게임 없음(M5-74) */
export const DEFAULT_SETTINGS: RoomSettings = {
  capacity: MAX_PLAYERS,
  rounds: [RANDOM_GAME, RANDOM_GAME, RANDOM_GAME],
  difficulty: "normal",
  excluded: [],
};

/** 판이 진행 중인 페이즈. 이때 자리가 빠지면 그 판 도중에 떠난 것이다 (final은 판이 끝난 뒤) */
export const PLAYING_PHASES: ReadonlySet<RoomState["phase"]> = new Set([
  "countdown",
  "playing",
  "roundResult",
]);

export function initialState(): RoomState {
  return {
    code: null,
    phase: "lobby",
    hostId: null,
    players: [],
    settings: structuredClone(DEFAULT_SETTINGS),
    activated: false,
    kicked: [],
    endsAt: null,
    clients: {},
    match: null,
    parallel: null,
    board: null,
  };
}

/** 끊긴 자리를 남겨 두는 시간. 이 안에 같은 참가자가 다시 들어오면 자리를 되찾는다 (ARCHITECTURE §6.5) */
export const GRACE_MS = 30_000;
/** 재접속 유예 만료 예약. key = playerId라 같은 사람의 예약은 하나뿐이다 */
const GRACE_EVENT = "graceExpired";
const GraceDataSchema = z.object({ playerId: z.string() });
/**
 * 자리가 있는 방이 스스로 깨어나 연결을 점검하는 간격 (SPEC Q59). 배포로 다시 시작하면 끊김 이벤트가 오지 않아,
 * 아무도 다시 오지 않는 방은 이 점검이 없으면 깨어날 일이 없다 (자리·코드가 영구히 남는다)
 */
export const WATCH_MS = 10 * 60 * 1000;
/** 연결 점검 예약. key가 없어 방마다 하나뿐이다 */
const WATCH_EVENT = "connectionCheck";

/**
 * 설정이 이 방에 맞는지. 형식(정원 2~12, 라운드 1~5개)은 zod가 먼저 확인한다.
 * 고를 수 있는 게임 id는 random + 넘겨받은 레지스트리뿐이고, 난이도도 그 게임들이 가진 값 중
 * 방 난이도(ROOM_DIFFICULTIES: 보통·어려움)만 받는다 (SPEC Q37·Q130. 매우 어려움은 오늘의 도전 전용). 레지스트리는 숨김 게임을 뺀 ctx.games라 숨긴 게임은 여기서 거부된다 (M5-28).
 * 뺀 게임(excluded)은 등록된 게임 id만, 겹치지 않게 받는다 (random 불가, M5-74).
 * 다 빼도 받는다 — 시작할 때 blockedRounds가 막는다 (사용자 결정)
 */
export function settingsAllowed(
  games: GameRegistry,
  settings: RoomSettings,
  playerCount: number,
): boolean {
  const ids = new Set<string>([RANDOM_GAME, ...Object.keys(games)]);
  const difficulties = new Set<string>(
    Object.values(games).flatMap((g) => roomDifficultiesOf(g.manifest)),
  );
  return (
    settings.capacity >= playerCount &&
    settings.rounds.every((id) => ids.has(id)) &&
    difficulties.has(settings.difficulty) &&
    settings.excluded.every((id) => id in games) &&
    new Set(settings.excluded).size === settings.excluded.length
  );
}

/** 클라이언트가 보는 방 상태. 첫 입장 뒤에만 부른다 (code·hostId가 정해진 뒤) */
export function toView(state: RoomState): RoomView {
  return {
    code: state.code ?? "",
    phase: state.phase,
    endsAt: state.endsAt,
    hostId: state.hostId ?? "",
    players: state.players,
    settings: state.settings,
  };
}

/**
 * hello 티켓이 확인된 연결. 이미 자리가 있으면(재접속·다른 창) 그 자리로 돌아오고, 없으면 정원 안에서 새 자리를 받는다.
 * 같은 참가자의 이전 연결은 GameRoom이 먼저 replaced로 닫는다 (SPEC Q38). 강퇴된 참가자는 다시 들어오지 못한다.
 * 경기 중(첫 카운트다운~최종 결과)에 처음 온 사람은 자리를 받지 않고 waiting으로 기다린다 (SPEC Q7).
 * 연결은 끊지 않고 그대로 두었다가 로비로 돌아올 때 {@link admitWaiting}이 들여보낸다
 */
export async function join(ctx: RoomContext, player: Player): Promise<void> {
  const state = ctx.state;
  const id = player.playerId;
  if (state.kicked.includes(id)) {
    ctx.reject(id, "kicked");
    return;
  }
  const seat = state.players.find((p) => p.id === id);
  if (seat) {
    seat.connected = true;
    seat.nickname = player.nickname;
    await ctx.cancel(GRACE_EVENT, id);
  } else {
    if (state.phase !== "lobby") {
      // 자리를 만들지 않으므로 저장할 것도, 다른 사람에게 알릴 것도 없다
      ctx.send(id, { t: "waiting", reason: "matchInProgress" });
      return;
    }
    if (state.players.length >= state.settings.capacity) {
      ctx.reject(id, "roomFull"); // SPEC Q32: 대기 없이 거부
      return;
    }
    state.players.push({ id, nickname: player.nickname, index: freeIndex(state), connected: true });
    state.hostId ??= id;
  }
  // 접속 기기는 연결마다 다시 본다 (다른 기기로 재접속, SPEC M7-21)
  if (player.client) state.clients[id] = player.client;
  // RoomHub 코드 만료는 GameRoom이 hello 확인 때 먼저 풀었다 (M7-18)
  state.activated = true;
  await ctx.save();
  ctx.send(id, { t: "welcome", you: id, state: toView(state), serverTime: Date.now() });
  ctx.broadcast({ t: "state", patch: { players: state.players } }, id);
  // 입장마다 다시 걸어 둔다. 점검이 생기기 전 배포에서 만들어진 방도 다음 입장 때 예약을 받는다
  await watchConnections(ctx);
}

/**
 * 로비로 돌아왔을 때, 경기 동안 기다리던 사람들을 들여보낸다 (SPEC Q7). match가 부른다.
 * 기다린 순서대로 넣고 정원이 차면 그 뒤는 거부한다 (SPEC Q32). 들어온 사람에게는 join과 같은 welcome이 간다
 */
export async function admitWaiting(ctx: RoomContext): Promise<void> {
  for (const player of ctx.waiting()) await join(ctx, player);
}

/** 확인된 연결이 끊김. 자리는 남겨 두고 연결 표시만 끈 뒤, 30초 뒤 유예 만료를 예약한다 */
export async function disconnect(ctx: RoomContext, player: Player): Promise<void> {
  const seat = ctx.state.players.find((p) => p.id === player.playerId);
  if (!seat?.connected) return;
  seat.connected = false;
  await ctx.save();
  await startGrace(ctx, seat.id);
  ctx.broadcast({ t: "state", patch: { players: ctx.state.players } });
}

/**
 * DO가 다시 시작한 뒤 자리의 connected를 남은 연결(live)에 맞춘다. Hibernation에서 깨어나면 연결이 남아 있어 바뀌지 않고,
 * 배포로 다시 시작하면 연결이 모두 끊겨 있다. 연결된 줄 알았는데 끊긴 자리는 끊김 처리(close 이벤트)를 받지 못했으므로 유예를 시작한다
 */
export async function reconcile(ctx: RoomContext, live: ReadonlySet<string>): Promise<void> {
  const dropped = ctx.state.players.filter((p) => p.connected && !live.has(p.id));
  if (dropped.length === 0) return;
  for (const seat of dropped) seat.connected = false;
  await ctx.save();
  for (const seat of dropped) await startGrace(ctx, seat.id);
}

function startGrace(ctx: RoomContext, playerId: string): Promise<void> {
  return ctx.schedule(Date.now() + GRACE_MS, {
    kind: GRACE_EVENT,
    key: playerId,
    data: { playerId },
  });
}

function watchConnections(ctx: RoomContext): Promise<void> {
  return ctx.schedule(Date.now() + WATCH_MS, { kind: WATCH_EVENT });
}

/**
 * 연결 점검 (SPEC Q59). 연결된 줄 알았는데 끊긴 자리에 유예를 시작하고, 자리가 남아 있으면 다음 점검을 건다.
 * 방이 정리되면 storage.deleteAll()로 이 예약도 사라진다
 */
async function connectionCheck(ctx: RoomContext): Promise<void> {
  if (ctx.state.players.length === 0) return;
  await reconcile(ctx, ctx.live());
  await watchConnections(ctx);
}

/**
 * 재접속 유예 만료. 알람은 늦거나 두 번 올 수 있으므로 지금도 끊긴 자리일 때만 정리한다
 * (그 사이 재접속했으면 예약이 취소되지만, 취소 전에 실행된 경우도 여기서 걸러진다)
 */
async function graceExpired(ctx: RoomContext, data: unknown): Promise<void> {
  const parsed = GraceDataSchema.safeParse(data);
  if (!parsed.success) return;
  const seat = ctx.state.players.find((p) => p.id === parsed.data.playerId);
  if (!seat || seat.connected) return;
  await removeSeat(ctx, seat.id, "grace");
}

/**
 * 자리를 뺀다 (유예 만료, 강퇴, 로비 나가기 — reason은 이용 통계용). 방장이었으면 연결된 사람 중 가장 먼저 들어온 사람, 없으면 남은 사람 중 가장 먼저 들어온
 * 사람에게 넘긴다 (SPEC Q39). 아무도 남지 않으면 방을 정리하고 코드를 해제한다 (SPEC Q27)
 */
async function removeSeat(ctx: RoomContext, playerId: string, reason: LeaveReason): Promise<void> {
  const state = ctx.state;
  // 빠진 시각. 판 기록의 이탈·abandoned에 같은 값을 쓴다 (사이의 await 뒤 Date.now()는 앞으로 갈 수 있다)
  const now = Date.now();
  state.players = state.players.filter((p) => p.id !== playerId);
  // 이용 통계 (SPEC M7-2): 경기 중이면 어느 게임 몇 라운드에서 빠졌는지. 방이 닫히기 전에 남긴다
  const inMatch = state.phase !== "lobby" && state.match !== null;
  ctx.metric({
    event: "seat_left",
    phase: state.phase,
    reason,
    gameId: inMatch ? state.match!.gameId : "",
    round: inMatch ? state.match!.round : 0,
    matchId: inMatch ? (state.match!.matchId ?? "") : "",
  });
  // D1 판 기록 (SPEC M7-21): 판 도중이면 그 사람이 빠진 시각·이유. 최종 결과 뒤라면 enterFinal이 이미 채웠다
  const midMatch = state.match !== null && PLAYING_PHASES.has(state.phase);
  if (midMatch) {
    ctx.matchLog.playerLeft({
      matchId: state.match!.matchId ?? "",
      playerRef: playerId,
      at: now,
      reason,
    });
  }
  delete state.clients[playerId];
  await ctx.cancel(GRACE_EVENT, playerId);
  if (state.players.length === 0) {
    // 경기 중 모두 나갔으면 그 판은 끝나지 않은 채 닫힌다
    if (midMatch) ctx.matchLog.abandon({ matchId: state.match!.matchId ?? "", at: now });
    await ctx.closeRoom();
    return;
  }
  const hostChanged = state.hostId === playerId;
  if (hostChanged) {
    state.hostId = (state.players.find((p) => p.connected) ?? state.players[0]!).id;
  }
  await ctx.save();
  ctx.broadcast({
    t: "state",
    patch: hostChanged
      ? { players: state.players, hostId: state.hostId! }
      : { players: state.players },
  });
}

export async function handle(ctx: RoomContext, player: Player, msg: LobbyMsg): Promise<void> {
  const state = ctx.state;
  // 자리가 없는 연결(경기 중 대기자, 정원 초과로 거부되는 중)과 경기 중 로비 메시지는 무시한다 — 설정·강퇴·나가기는 로비에서만
  if (state.phase !== "lobby" || !state.players.some((p) => p.id === player.playerId)) return;
  switch (msg.t) {
    case "settings":
      return changeSettings(ctx, player, msg.settings);
    case "kick":
      return kick(ctx, player, msg.target);
    case "leave":
      // 유예 없이 바로 뺀다 (SPEC M5-56). 뒤이어 연결이 닫혀도 disconnect는 자리가 없어 아무것도 하지 않는다
      return removeSeat(ctx, player.playerId, "leave");
  }
}

async function changeSettings(ctx: RoomContext, player: Player, settings: RoomSettings) {
  const state = ctx.state;
  if (state.hostId !== player.playerId) return ctx.send(player.playerId, notHost);
  if (!settingsAllowed(ctx.games, settings, state.players.length)) {
    return ctx.send(player.playerId, { t: "error", code: "badSettings" });
  }
  state.settings = settings;
  await ctx.save();
  ctx.broadcast({ t: "state", patch: { settings } });
}

/** 강퇴: 자리를 빼고 같은 방 재입장을 막는다 (guestId 기준, ARCHITECTURE §6.5). 끊겨 유예 중인 사람도 강퇴할 수 있다 */
async function kick(ctx: RoomContext, player: Player, target: string) {
  const state = ctx.state;
  if (state.hostId !== player.playerId) return ctx.send(player.playerId, notHost);
  if (target === player.playerId || !state.players.some((p) => p.id === target)) return;
  state.kicked.push(target);
  ctx.reject(target, "kicked");
  await removeSeat(ctx, target, "kick");
}

const notHost = { t: "error", code: "notHost" } as const;

/** 비어 있는 가장 작은 자리 번호 (색상·시작 위치). 정원이 12 이하라 항상 있다 */
function freeIndex(state: RoomState): number {
  const used = new Set(state.players.map((p) => p.index));
  let index = 0;
  while (used.has(index)) index++;
  return index;
}

/** 로비가 거는 예약의 처리 함수 (kind → 함수) */
export const events: Record<string, EventHandler> = {
  [GRACE_EVENT]: graceExpired,
  [WATCH_EVENT]: connectionCheck,
};

/**
 * 이모지 반응: 자리가 있는 참가자의 반응을 보낸 사람 포함 모두에게 알린다 (SPEC Q8·Q30).
 * 로비·라운드 결과·최종 결과(REACTION_PHASES)에서만 받고, 카운트다운·플레이 중에는 에러 없이 버린다 (M7-14).
 * 저장하지 않는다. 횟수 제한은 연결 단위라 GameRoom이 {@link ReactionLimiter}로 먼저 거른다
 */
export function react(ctx: RoomContext, player: Player, e: EmojiId): void {
  if (!reactionsOpen(ctx.state.phase)) return;
  if (!ctx.state.players.some((p) => p.id === player.playerId)) return;
  ctx.broadcast({ t: "reaction", from: player.playerId, e });
}

/**
 * 연결(WebSocket)마다 최근 windowMs 안에 받은 반응 시각을 들고 count번을 넘으면 거절한다 (SPEC Q30).
 * 메모리에만 둔다. DO가 잠들거나 다시 시작하면 비워지는데, 잠드는 건 메시지가 없을 때라 제한에 영향이 없다
 */
export class ReactionLimiter {
  private readonly sent = new WeakMap<object, number[]>();

  allow(conn: object, now: number): boolean {
    const recent = (this.sent.get(conn) ?? []).filter((t) => now - t < REACTION_LIMIT.windowMs);
    const ok = recent.length < REACTION_LIMIT.count;
    if (ok) recent.push(now);
    this.sent.set(conn, recent);
    return ok;
  }
}
