"use client";

import type { RoomPlayer } from "@hocade/shared";
import { useEffect, useState } from "react";
import { connectRoom, type CloseReason, type ConnectionStatus } from "../../../../lib/ws";

// M2-12 데모: /dev/ws?code=K7QM 로 방에 붙어 연결 상태·참가자를 보여준다. 끊겼다 다시 붙는지 E2E가 확인한다
export default function WsDemoPage() {
  const [status, setStatus] = useState<ConnectionStatus | "noCode">("connecting");
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [opens, setOpens] = useState(0);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    if (!code) {
      setStatus("noCode");
      return;
    }
    const conn = connectRoom({
      code,
      nickname: "데모",
      onStatus: (s, r) => {
        setStatus(s);
        setReason(r ?? null);
        if (s === "open") setOpens((n) => n + 1);
      },
      onMessage: (msg) => {
        if (msg.t === "welcome") {
          setMe(msg.you);
          setPlayers(msg.state.players);
        } else if (msg.t === "state" && msg.patch.players) {
          setPlayers(msg.patch.players);
        }
      },
    });
    return () => conn.close();
  }, []);

  return (
    <>
      <h1 className="mb-4 text-xl font-bold">WebSocket 데모</h1>
      <dl
        className="grid grid-cols-2 gap-2"
        data-ws-status={status}
        data-ws-opens={opens}
        data-ws-reason={reason ?? ""}
      >
        <dt>상태</dt>
        <dd>
          {status}
          {reason && ` (${reason})`}
        </dd>
        <dt>open 횟수</dt>
        <dd>{opens}</dd>
        <dt>나</dt>
        <dd>{me}</dd>
      </dl>
      <ul className="mt-4" data-ws-players={players.length}>
        {players.map((p) => (
          <li key={p.id}>
            #{p.index} {p.nickname} {p.connected ? "" : "(끊김)"}
          </li>
        ))}
      </ul>
    </>
  );
}
