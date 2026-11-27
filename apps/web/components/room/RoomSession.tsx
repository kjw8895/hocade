"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef } from "react";
import { useRoomStore } from "../../lib/room-store";
import { connectRoom, type AppMsg, type CloseReason, type RoomConnection } from "../../lib/ws";
import { Lobby } from "./Lobby";
import { MatchScreen } from "./MatchScreen";
import { ReactionOverlay } from "./Reactions";

/** 방 연결을 열고 페이즈에 맞는 화면을 그린다 (로비 ↔ 경기, ARCHITECTURE §6.2) */
export function RoomSession({
  code,
  nickname,
  onNicknameRejected,
}: {
  code: string;
  nickname: string;
  onNicknameRejected: () => void;
}) {
  const conn = useRef<RoomConnection | null>(null);
  /**
   * B형 틱 스냅샷(snap)을 받을 곳. 틱마다 오는 값이라 Zustand store(React state)에 넣지 않고
   * GameStage가 등록한 함수로 바로 넘긴다 (ARCHITECTURE §11.2)
   */
  const snapSink = useRef<
    ((tick: number, s: unknown, ack?: Readonly<Record<string, number>>) => void) | null
  >(null);
  // 부모가 매번 새 함수를 넘겨도 다시 접속하지 않게 ref로 둔다
  const nicknameRejected = useRef(onNicknameRejected);
  nicknameRejected.current = onNicknameRejected;
  const status = useRoomStore((s) => s.status);
  const reason = useRoomStore((s) => s.reason);
  const view = useRoomStore((s) => s.view);
  const waiting = useRoomStore((s) => s.waiting);

  useEffect(() => {
    const store = useRoomStore.getState();
    store.reset();
    const c = connectRoom({
      code,
      nickname,
      onMessage: (msg) => {
        if (msg.t === "snap") return snapSink.current?.(msg.tick, msg.s, msg.ack);
        useRoomStore.getState().receive(msg);
      },
      onStatus: (s, r) => {
        useRoomStore.getState().setStatus(s, r);
        if (r === "badNickname") nicknameRejected.current();
      },
    });
    conn.current = c;
    return () => {
      c.close();
      conn.current = null;
    };
  }, [code, nickname]);

  const send = (msg: AppMsg) => conn.current?.send(msg) ?? false;
  // 남은 시간은 서버 절대 시각(endsAt) 기준이라, 동기화 오프셋을 반영한 시계를 화면에 넘긴다 (SPEC Q44)
  const serverNow = useCallback(() => conn.current?.serverNow() ?? Date.now(), []);

  if (status === "closed" && reason !== "closedByClient") {
    return (
      <main
        className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-6 p-6 text-center"
        data-room-status="closed"
        data-close-reason={reason ?? ""}
      >
        <h1 className="text-4xl font-bold tracking-widest">{code}</h1>
        <p className="text-chalk-dim">{CLOSED[reason ?? "roomNotFound"]}</p>
        <Link
          className="bg-gold text-ink border-ink rounded-full border-[3px] px-5 py-2.5 font-bold shadow-[0_4px_0_var(--color-gold-deep)]"
          href="/"
        >
          홈으로
        </Link>
      </main>
    );
  }

  // 경기 중에 와서 아직 자리가 없다 (SPEC Q7). 연결은 그대로 두고, 경기가 끝나면 서버가 welcome을 보낸다
  if (waiting && !view) {
    return (
      <main
        className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-4 p-6 text-center"
        data-room-status="waiting"
      >
        <h1 className="text-4xl font-bold tracking-widest">{code}</h1>
        <p className="text-xl font-bold">지금 경기 중이에요</p>
        <p className="text-chalk-dim">경기가 끝나면 자동으로 들어가요. 이 화면을 열어 두세요.</p>
      </main>
    );
  }

  if (!view) {
    return (
      <main
        className="flex min-h-dvh items-center justify-center text-chalk-dim"
        data-room-status="connecting"
      >
        들어가는 중…
      </main>
    );
  }

  return (
    <>
      {status === "reconnecting" && (
        <div
          className="bg-gold text-ink fixed inset-x-0 top-0 z-10 py-2 text-center text-sm font-bold"
          role="status"
        >
          연결이 끊겨 다시 연결하는 중…
        </div>
      )}
      <ReactionOverlay />
      {view.phase === "lobby" ? (
        <Lobby view={view} send={send} />
      ) : (
        <MatchScreen view={view} send={send} serverNow={serverNow} snapSink={snapSink} />
      )}
    </>
  );
}

// 다국어는 M6-1. 다시 붙지 않고 끝난 이유 (lib/ws CloseReason)
const CLOSED: Record<Exclude<CloseReason, "closedByClient">, string> = {
  kicked: "방장이 내보냈어요.",
  replaced: "다른 창에서 이 방을 열었어요.",
  roomFull: "방이 가득 찼어요.",
  upgradeRequired: "새 버전이 나왔어요. 새로고침해 주세요.",
  roomNotFound: "방이 닫혔어요.",
  badNickname: "닉네임을 다시 입력해 주세요.",
  badGuest: "잠시 후 다시 시도해 주세요.",
};
