"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { useRoomStore } from "../../lib/room-store";
import { connectRoom, type AppMsg, type CloseReason, type RoomConnection } from "../../lib/ws";
import { Lobby } from "./Lobby";
import { ReactionOverlay } from "./Reactions";

/** 방 연결을 열고 상태에 맞는 화면을 그린다. 경기 화면(카운트다운~결과)은 M3에서 붙는다 */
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
  // 부모가 매번 새 함수를 넘겨도 다시 접속하지 않게 ref로 둔다
  const nicknameRejected = useRef(onNicknameRejected);
  nicknameRejected.current = onNicknameRejected;
  const status = useRoomStore((s) => s.status);
  const reason = useRoomStore((s) => s.reason);
  const view = useRoomStore((s) => s.view);

  useEffect(() => {
    const store = useRoomStore.getState();
    store.reset();
    const c = connectRoom({
      code,
      nickname,
      onMessage: (msg) => useRoomStore.getState().receive(msg),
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

  if (status === "closed" && reason !== "closedByClient") {
    return (
      <main
        className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-6 p-6 text-center"
        data-room-status="closed"
        data-close-reason={reason ?? ""}
      >
        <h1 className="text-4xl font-bold tracking-widest">{code}</h1>
        <p className="text-slate-600">{CLOSED[reason ?? "roomNotFound"]}</p>
        <Link className="rounded-lg bg-slate-900 px-4 py-2 text-white" href="/">
          홈으로
        </Link>
      </main>
    );
  }

  if (!view) {
    return (
      <main
        className="flex min-h-dvh items-center justify-center text-slate-600"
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
          className="fixed inset-x-0 top-0 z-10 bg-amber-100 py-2 text-center text-sm text-amber-900"
          role="status"
        >
          연결이 끊겨 다시 연결하는 중…
        </div>
      )}
      <ReactionOverlay />
      <Lobby view={view} send={send} />
    </>
  );
}

// 다국어는 M6-1. 다시 붙지 않고 끝난 이유 (lib/ws CloseReason)
const CLOSED: Record<Exclude<CloseReason, "closedByClient">, string> = {
  kicked: "방장이 내보냈어요.",
  replaced: "다른 창에서 이 방을 열었어요.",
  roomFull: "방이 가득 찼어요.",
  roomNotFound: "방이 닫혔어요.",
  badNickname: "닉네임을 다시 입력해 주세요.",
  badGuest: "잠시 후 다시 시도해 주세요.",
};
