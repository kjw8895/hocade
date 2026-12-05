"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createStageSink } from "../../lib/netcode";
import { useRoomStore } from "../../lib/room-store";
import { connectRoom, type AppMsg, type RoomConnection } from "../../lib/ws";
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
  const t = useTranslations("session");
  const tCommon = useTranslations("common");
  const conn = useRef<RoomConnection | null>(null);
  /**
   * 실시간형 틱 스냅샷(snap)과 판형 공유 판(board, SPEC M5-85)을 받을 곳. 자주 오는 값이라 Zustand store(React state)에
   * 넣지 않고 GameStage가 꽂은 함수로 바로 넘긴다 (ARCHITECTURE §11.2)
   */
  const [sink] = useState(createStageSink);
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
        // 새 라운드: 지난 라운드의 공유 판을 버린다. 재접속이면 서버가 round 다음에 지금 판을 보낸다 (M5-85)
        if (msg.t === "round") sink.clear();
        if (msg.t === "snap" || msg.t === "board") return sink.push(msg);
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
  }, [code, nickname, sink]);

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
        <p className="text-chalk-dim">{t(`closed.${reason ?? "roomNotFound"}`)}</p>
        <Link
          className="bg-gold text-ink border-ink rounded-full border-[3px] px-5 py-2.5 font-bold shadow-[0_4px_0_var(--color-gold-deep)]"
          href="/"
        >
          {tCommon("home")}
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
        <p className="text-xl font-bold">{t("waitingTitle")}</p>
        <p className="text-chalk-dim">{t("waitingBody")}</p>
      </main>
    );
  }

  if (!view) {
    return (
      <main
        className="flex min-h-dvh items-center justify-center text-chalk-dim"
        data-room-status="connecting"
      >
        {t("connecting")}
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
          {t("reconnecting")}
        </div>
      )}
      <ReactionOverlay />
      {view.phase === "lobby" ? (
        <Lobby view={view} send={send} />
      ) : (
        <MatchScreen view={view} send={send} serverNow={serverNow} sink={sink} />
      )}
    </>
  );
}
