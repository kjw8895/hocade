"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readRoomCode } from "../../lib/roomPath";

type Status = "checking" | "found" | "notFound" | "noCode" | "error";

/** 방 화면 셸. 방이 있는지 확인하고, 소문자 주소는 대문자로 바꿔 둔다. 닉네임 입력·로비는 M2-11에서 이 자리에 붙는다 */
export function RoomShell() {
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    const found = readRoomCode(window.location.pathname);
    setCode(found);
    if (!found) {
      setStatus("noCode");
      return;
    }
    if (window.location.pathname !== `/${found}`) {
      window.history.replaceState(null, "", `/${found}${window.location.search}`);
    }
    let cancelled = false;
    fetch(`/api/rooms/${found}`)
      .then((res) => {
        if (!cancelled) setStatus(res.ok ? "found" : res.status === 404 ? "notFound" : "error");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main
      className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center"
      data-room-status={status}
    >
      {code && <h1 className="text-4xl font-bold tracking-widest">{code}</h1>}
      <p className="text-slate-600">{MESSAGES[status]}</p>
      {(status === "notFound" || status === "noCode") && (
        <Link className="rounded-lg bg-slate-900 px-4 py-2 text-white" href="/">
          홈으로
        </Link>
      )}
    </main>
  );
}

// 다국어는 M6-1에서 next-intl로 옮긴다
const MESSAGES: Record<Status, string> = {
  checking: "방을 찾는 중…",
  found: "방에 들어가는 중…",
  notFound: "방을 찾을 수 없어요. 코드가 맞는지, 방이 닫히지 않았는지 확인해 주세요.",
  noCode: "방 코드가 없어요.",
  error: "잠시 후 다시 시도해 주세요.",
};
