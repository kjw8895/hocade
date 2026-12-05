// 방 상태 (ARCHITECTURE §11.1). 서버 메시지를 받아 RoomView를 유지한다. 서버가 권위이므로 화면은 이 값을 그린다.
// 예외는 방장이 보내고 아직 반영되지 않은 설정(pendingSettings) 하나다
import type {
  EmojiId,
  ErrorCode,
  RankEntry,
  RoomSettings,
  RoomView,
  ServerMsg,
} from "@hocade/shared";
import { create } from "zustand";
import { REACTION_MAX_SHOWN, REACTION_SHOW_MS } from "./reactions";
import type { CloseReason, ConnectionStatus } from "./ws";

/** welcome은 전체 상태, state는 바뀐 필드만 덮어쓴다. welcome 전의 patch는 버린다 */
export function applyServerMsg(view: RoomView | null, msg: ServerMsg): RoomView | null {
  if (msg.t === "welcome") return msg.state;
  if (msg.t === "state") return view ? { ...view, ...msg.patch } : null;
  return view;
}

export function sameSettings(a: RoomSettings, b: RoomSettings): boolean {
  return (
    a.capacity === b.capacity &&
    a.difficulty === b.difficulty &&
    a.rounds.length === b.rounds.length &&
    a.rounds.every((g, i) => g === b.rounds[i]) &&
    a.excluded.length === b.excluded.length &&
    a.excluded.every((g, i) => g === b.excluded[i])
  );
}

/** 지금 라운드 (서버 round 메시지, SPEC Q44). 카운트다운 진입 때 오고 경기가 끝나면 비운다 */
export interface RoundInfo {
  round: number;
  gameId: string;
  gameVersion: number;
  seed: number;
  difficulty: string;
  /** 플레이 종료 서버 시각 */
  endsAt: number;
  /** 경기 시작 인원 (SPEC Q19·M5-85). 판 크기를 인원으로 정하는 판형 게임이 쓴다. 이전 서버는 보내지 않는다 */
  players?: number;
}

/**
 * 마지막 result. 라운드 결과와 최종 결과가 같은 메시지로 오므로,
 * 어느 쪽인지는 view.phase(roundResult · final)로 읽는다 (ARCHITECTURE §6.2)
 */
export interface ResultInfo {
  ranking: RankEntry[];
  scores: Record<string, number>;
}

/** 끝난 라운드 하나의 기록. 1인 경기 최종 화면은 총점이 늘 0이라 이 값을 보여 준다 (SPEC Q17) */
export interface RoundRecord {
  round: number;
  gameId: string;
  ranking: RankEntry[];
}

/** 화면에 떠 있는 반응. key는 같은 사람이 같은 이모지를 연달아 보내도 구분하려고 붙인다 */
export interface ShownReaction {
  key: number;
  from: string;
  e: EmojiId;
}

interface RoomStore {
  status: ConnectionStatus;
  /** status가 closed일 때 이유 */
  reason: CloseReason | null;
  /** 내 playerId */
  me: string | null;
  view: RoomView | null;
  /** 지금 라운드. 로비로 돌아오면 비운다 */
  round: RoundInfo | null;
  /** 마지막 result. roundResult·final 화면이 읽는다 */
  result: ResultInfo | null;
  /** 이번 경기에서 끝난 라운드들 (순서대로) */
  history: RoundRecord[];
  /** 마지막으로 받은 동작 거부 (notHost·badSettings). 화면에 잠깐 보여 준다 */
  rejected: ErrorCode | null;
  /**
   * badSettings로 거부된 설정. 서버는 코드 하나만 보내므로, 무엇이 걸렸는지는
   * 화면이 이 값과 지금 인원으로 가린다 (lib/lobby.ts badSettingsReason)
   */
  rejectedSettings: RoomSettings | null;
  /**
   * 방장이 보냈지만 서버 반영(patch)을 아직 못 받은 설정. 방장이 연달아 바꿀 때 다음 변경을 이 값에서 만들어야
   * 앞의 변경이 되돌아가지 않는다. 보낸 설정과 같은 patch가 오거나 badSettings를 받으면 지운다
   */
  pendingSettings: RoomSettings | null;
  /** 받은 반응. REACTION_SHOW_MS 뒤 사라진다 */
  reactions: ShownReaction[];
  /** 경기 중에 와서 자리를 받지 못했다 (SPEC Q7). 경기가 끝나 welcome을 받으면 풀린다 */
  waiting: boolean;
  receive(msg: ServerMsg): void;
  proposeSettings(settings: RoomSettings): void;
  setStatus(status: ConnectionStatus, reason?: CloseReason): void;
  clearRejected(): void;
  reset(): void;
}

const initial = {
  status: "connecting" as ConnectionStatus,
  reason: null,
  me: null,
  view: null,
  round: null,
  result: null,
  history: [] as RoundRecord[],
  rejected: null,
  rejectedSettings: null,
  pendingSettings: null,
  reactions: [] as ShownReaction[],
  waiting: false,
};

let reactionKey = 0;

function settlePending(pending: RoomSettings | null, msg: ServerMsg): RoomSettings | null {
  if (!pending) return null;
  if (msg.t === "welcome") return null;
  if (msg.t === "error" && (msg.code === "badSettings" || msg.code === "notHost")) return null;
  if (msg.t === "state" && msg.patch.settings && sameSettings(msg.patch.settings, pending))
    return null;
  return pending;
}

/** round 메시지를 보관하고, 로비로 돌아오면 버린다 (경기가 끝났다) */
function nextRound(
  current: RoundInfo | null,
  msg: ServerMsg,
  view: RoomView | null,
): RoundInfo | null {
  if (msg.t === "round") {
    return {
      round: msg.round,
      gameId: msg.gameId,
      gameVersion: msg.gameVersion,
      seed: msg.seed,
      difficulty: msg.difficulty,
      endsAt: msg.endsAt,
      ...(msg.players !== undefined ? { players: msg.players } : {}),
    };
  }
  // welcome에는 round가 없다. 경기 중 재접속이면 서버가 round를 뒤이어 다시 보낸다 (room/match.ts resendRound)
  if (msg.t === "welcome") return null;
  return view?.phase === "lobby" ? null : current;
}

/** result는 roundResult·final 화면이 읽는다. 로비로 돌아오면 버린다 */
function nextResult(
  current: ResultInfo | null,
  msg: ServerMsg,
  view: RoomView | null,
): ResultInfo | null {
  if (msg.t === "result") return { ranking: msg.ranking, scores: msg.scores };
  if (msg.t === "welcome") return null;
  return view?.phase === "lobby" ? null : current;
}

/**
 * 라운드가 끝날 때 그 기록을 쌓는다. 서버는 result를 먼저, 페이즈 patch를 나중에 보내므로
 * (ARCHITECTURE §6.2) phase가 roundResult로 바뀌는 순간 store의 result가 그 라운드 것이다
 */
function nextHistory(
  s: { history: RoundRecord[]; result: ResultInfo | null; round: RoundInfo | null },
  msg: ServerMsg,
  view: RoomView | null,
): RoundRecord[] {
  if (msg.t === "welcome") return [];
  if (msg.t === "state" && msg.patch.phase === "roundResult" && s.result && s.round) {
    return [
      ...s.history,
      { round: s.round.round, gameId: s.round.gameId, ranking: s.result.ranking },
    ];
  }
  return view?.phase === "lobby" ? [] : s.history;
}

export const useRoomStore = create<RoomStore>((set) => ({
  ...initial,
  receive: (msg) => {
    if (msg.t === "reaction") {
      const shown = { key: ++reactionKey, from: msg.from, e: msg.e };
      set((s) => ({ reactions: [...s.reactions, shown].slice(-REACTION_MAX_SHOWN) }));
      setTimeout(
        () => set((s) => ({ reactions: s.reactions.filter((r) => r.key !== shown.key) })),
        REACTION_SHOW_MS,
      );
      return;
    }
    set((s) => {
      const view = applyServerMsg(s.view, msg);
      return {
        view,
        me: msg.t === "welcome" ? msg.you : s.me,
        round: nextRound(s.round, msg, view),
        result: nextResult(s.result, msg, view),
        history: nextHistory(s, msg, view),
        rejected:
          msg.t === "error" && (msg.code === "notHost" || msg.code === "badSettings")
            ? msg.code
            : s.rejected,
        // 거부된 설정은 pendingSettings가 지워지기 전에 챙겨 둔다
        rejectedSettings:
          msg.t === "error" && msg.code === "badSettings" ? s.pendingSettings : s.rejectedSettings,
        pendingSettings: settlePending(s.pendingSettings, msg),
        // 경기가 끝나 자리를 받으면(welcome) 대기가 풀린다
        waiting: msg.t === "waiting" ? true : msg.t === "welcome" ? false : s.waiting,
      };
    });
  },
  proposeSettings: (settings) =>
    set({ pendingSettings: settings, rejected: null, rejectedSettings: null }),
  setStatus: (status, reason) => set({ status, reason: reason ?? null }),
  clearRejected: () => set({ rejected: null, rejectedSettings: null }),
  reset: () => set(initial),
}));
