// 방 상태 (ARCHITECTURE §11.1). 서버 메시지를 받아 RoomView를 유지한다. 서버가 권위이므로 화면은 이 값을 그린다.
// 예외는 방장이 보내고 아직 반영되지 않은 설정(pendingSettings) 하나다
import type { EmojiId, ErrorCode, RoomSettings, RoomView, ServerMsg } from "@hocade/shared";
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
    a.rounds.every((g, i) => g === b.rounds[i])
  );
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
  /** 마지막으로 받은 동작 거부 (notHost·badSettings). 화면에 잠깐 보여 준다 */
  rejected: ErrorCode | null;
  /**
   * 방장이 보냈지만 서버 반영(patch)을 아직 못 받은 설정. 방장이 연달아 바꿀 때 다음 변경을 이 값에서 만들어야
   * 앞의 변경이 되돌아가지 않는다. 보낸 설정과 같은 patch가 오거나 badSettings를 받으면 지운다
   */
  pendingSettings: RoomSettings | null;
  /** 받은 반응. REACTION_SHOW_MS 뒤 사라진다 */
  reactions: ShownReaction[];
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
  rejected: null,
  pendingSettings: null,
  reactions: [] as ShownReaction[],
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
    set((s) => ({
      view: applyServerMsg(s.view, msg),
      me: msg.t === "welcome" ? msg.you : s.me,
      rejected:
        msg.t === "error" && (msg.code === "notHost" || msg.code === "badSettings")
          ? msg.code
          : s.rejected,
      pendingSettings: settlePending(s.pendingSettings, msg),
    }));
  },
  proposeSettings: (settings) => set({ pendingSettings: settings, rejected: null }),
  setStatus: (status, reason) => set({ status, reason: reason ?? null }),
  clearRejected: () => set({ rejected: null }),
  reset: () => set(initial),
}));
