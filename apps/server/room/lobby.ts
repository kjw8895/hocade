// 입장·퇴장·강퇴·설정(정원 포함), 방장 위임, 재접속 유예, 이모지 (ARCHITECTURE §6.1, §6.5).
// M2-8: 입장·끊김·강퇴·설정. 재접속 유예·방장 위임·재입장 차단은 M2-9, 이모지는 M2-13
import { MAX_PLAYERS, type ClientMsg, type RoomSettings, type RoomView } from "@hocade/shared";
import { games } from "@hocade/games";
import type { EventHandler, Player, RoomContext, RoomState } from "./context";

/** 로비 모듈이 받는 메시지 */
export type LobbyMsg = Extract<
  ClientMsg,
  { t: "settings" | "start" | "kick" | "rematch" | "react" }
>;

/** 무작위 게임 라운드 (SPEC Q14) */
export const RANDOM_GAME = "random";

/** 새 방 설정: 정원 12(Q12), 3라운드 모두 무작위(Q13·Q37), 난이도 normal(Q37) */
export const DEFAULT_SETTINGS: RoomSettings = {
  capacity: MAX_PLAYERS,
  rounds: [RANDOM_GAME, RANDOM_GAME, RANDOM_GAME],
  difficulty: "normal",
};

export function initialState(): RoomState {
  return {
    code: null,
    phase: "lobby",
    hostId: null,
    players: [],
    settings: structuredClone(DEFAULT_SETTINGS),
    activated: false,
  };
}

/** 등록된 게임 id + random만, 난이도는 등록된 게임들이 가진 값만 받는다 (SPEC Q37). 대체 규칙은 M5-1 */
const GAME_IDS = new Set<string>([RANDOM_GAME, ...Object.keys(games)]);
const DIFFICULTIES = new Set<string>(Object.values(games).flatMap((g) => g.manifest.difficulties));

/** 설정이 이 방에 맞는지. 형식(정원 2~12, 라운드 1~5개)은 zod가 먼저 확인한다 */
export function settingsAllowed(settings: RoomSettings, playerCount: number): boolean {
  return (
    settings.capacity >= playerCount &&
    settings.rounds.every((id) => GAME_IDS.has(id)) &&
    DIFFICULTIES.has(settings.difficulty)
  );
}

/** 클라이언트가 보는 방 상태. 첫 입장 뒤에만 부른다 (code·hostId가 정해진 뒤) */
export function toView(state: RoomState): RoomView {
  return {
    code: state.code ?? "",
    phase: state.phase,
    hostId: state.hostId ?? "",
    players: state.players,
    settings: state.settings,
  };
}

/**
 * hello 티켓이 확인된 연결. 이미 자리가 있으면(재접속·다른 창) 그 자리로 돌아오고, 없으면 정원 안에서 새 자리를 받는다.
 * 같은 참가자의 이전 연결은 GameRoom이 먼저 replaced로 닫는다 (SPEC Q38).
 * 경기 중 신규 입장 대기는 M3-8
 */
export async function join(ctx: RoomContext, player: Player): Promise<void> {
  const state = ctx.state;
  const id = player.playerId;
  const seat = state.players.find((p) => p.id === id);
  if (seat) {
    seat.connected = true;
    seat.nickname = player.nickname;
  } else {
    if (state.players.length >= state.settings.capacity) {
      ctx.reject(id, "roomFull"); // SPEC Q32: 대기 없이 거부
      return;
    }
    state.players.push({ id, nickname: player.nickname, index: freeIndex(state), connected: true });
    state.hostId ??= id;
  }
  const firstJoin = !state.activated;
  state.activated = true;
  await ctx.save();
  ctx.send(id, { t: "welcome", you: id, state: toView(state), serverTime: Date.now() });
  ctx.broadcast({ t: "state", patch: { players: state.players } }, id);
  // RoomHub 호출은 다른 DO로 가는 요청이라 기다리는 동안 다른 메시지가 처리될 수 있다. welcome을 먼저 보내 순서를 지킨다
  if (firstJoin) await ctx.activateCode();
}

/** 확인된 연결이 끊김. 자리는 남겨 두고 연결 표시만 끈다. 유예 만료 후 정리는 M2-9 */
export async function disconnect(ctx: RoomContext, player: Player): Promise<void> {
  const seat = ctx.state.players.find((p) => p.id === player.playerId);
  if (!seat?.connected) return;
  seat.connected = false;
  await ctx.save();
  ctx.broadcast({ t: "state", patch: { players: ctx.state.players } });
}

export async function handle(ctx: RoomContext, player: Player, msg: LobbyMsg): Promise<void> {
  const state = ctx.state;
  // 자리가 없는 연결(정원 초과로 거부되는 중)과 경기 중 로비 메시지는 무시한다. 경기 중 강퇴는 M3-8과 함께 정한다
  if (state.phase !== "lobby" || !state.players.some((p) => p.id === player.playerId)) return;
  switch (msg.t) {
    case "settings":
      return changeSettings(ctx, player, msg.settings);
    case "kick":
      return kick(ctx, player, msg.target);
    default:
      return; // start·rematch는 M3-1, react는 M2-13
  }
}

async function changeSettings(ctx: RoomContext, player: Player, settings: RoomSettings) {
  const state = ctx.state;
  if (state.hostId !== player.playerId) return ctx.send(player.playerId, notHost);
  if (!settingsAllowed(settings, state.players.length)) {
    return ctx.send(player.playerId, { t: "error", code: "badSettings" });
  }
  state.settings = settings;
  await ctx.save();
  ctx.broadcast({ t: "state", patch: { settings } });
}

async function kick(ctx: RoomContext, player: Player, target: string) {
  const state = ctx.state;
  if (state.hostId !== player.playerId) return ctx.send(player.playerId, notHost);
  if (target === player.playerId || !state.players.some((p) => p.id === target)) return;
  state.players = state.players.filter((p) => p.id !== target);
  await ctx.save();
  ctx.reject(target, "kicked");
  ctx.broadcast({ t: "state", patch: { players: state.players } });
}

const notHost = { t: "error", code: "notHost" } as const;

/** 비어 있는 가장 작은 자리 번호 (색상·시작 위치). 정원이 12 이하라 항상 있다 */
function freeIndex(state: RoomState): number {
  const used = new Set(state.players.map((p) => p.index));
  let index = 0;
  while (used.has(index)) index++;
  return index;
}

/** 로비가 거는 예약의 처리 함수 (kind → 함수). M2-9에서 재접속 유예 만료를 더한다 */
export const events: Record<string, EventHandler> = {};
