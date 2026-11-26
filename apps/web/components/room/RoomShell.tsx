"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readRoomCode } from "../../lib/roomPath";
import { NicknameForm } from "./NicknameForm";
import { RoomSession } from "./RoomSession";

type Status = "checking" | "found" | "notFound" | "noCode" | "error";

/**
 * 방 화면. 방이 있는지 확인하고(소문자 주소는 대문자로 바꿔 둔다), 닉네임을 받은 뒤 방에 접속한다.
 * 닉네임 단계는 초대 링크로 오든 방을 만들었든 매번 보여 준다 (SPEC Q42)
 */
export function RoomShell() {
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("checking");
  const [nickname, setNickname] = useState<string | null>(null);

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

  if (code && status === "found" && nickname) {
    return (
      <RoomSession code={code} nickname={nickname} onNicknameRejected={() => setNickname(null)} />
    );
  }

  return (
    <main
      className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-6 p-6 text-center"
      data-room-status={status}
    >
      {code && <h1 className="text-4xl font-bold tracking-widest">{code}</h1>}
      {status === "found" ? (
        <NicknameForm onSubmit={setNickname} />
      ) : (
        <p className="text-chalk-dim">{MESSAGES[status]}</p>
      )}
      {(status === "notFound" || status === "noCode") && (
        <Link
          className="bg-gold text-ink border-ink rounded-full border-[3px] px-5 py-2.5 font-bold shadow-[0_4px_0_var(--color-gold-deep)]"
          href="/"
        >
          홈으로
        </Link>
      )}
    </main>
  );
}

// 다국어는 M6-1에서 next-intl로 옮긴다
const MESSAGES: Record<Exclude<Status, "found">, string> = {
  checking: "방을 찾는 중…",
  notFound: "방을 찾을 수 없어요. 코드가 맞는지, 방이 닫히지 않았는지 확인해 주세요.",
  noCode: "방 코드가 없어요.",
  error: "잠시 후 다시 시도해 주세요.",
};
