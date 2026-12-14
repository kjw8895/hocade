"use client";

import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { readRoomCode } from "../../lib/roomPath";
import { unlockSoundOnGesture } from "../../lib/sound";
import { NicknameForm } from "./NicknameForm";
import { RoomSession } from "./RoomSession";

type Status = "checking" | "found" | "notFound" | "noCode" | "error";

/**
 * 방 화면. 방이 있는지 확인하고(소문자 주소는 대문자로 바꿔 둔다), 닉네임을 받은 뒤 방에 접속한다.
 * 닉네임 단계는 초대 링크로 오든 방을 만들었든 매번 보여 주고, 취소하면 홈으로 간다 (SPEC Q42·M5-98)
 */
export function RoomShell() {
  const t = useTranslations();
  const router = useRouter();
  const [code, setCode] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("checking");
  const [nickname, setNickname] = useState<string | null>(null);

  // 모바일은 사용자 동작 안에서만 소리를 켤 수 있다. 입장·시작 버튼을 누를 때 깨워 둔다 (SPEC M10-5)
  useEffect(() => unlockSoundOnGesture(), []);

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
        // 취소는 홈으로. 접속 전이라 서버에 알릴 것이 없고, 아무도 안 들어온 방은 10분 뒤 정리된다 (Q27)
        <NicknameForm onSubmit={setNickname} onCancel={() => router.push("/")} />
      ) : (
        <p className="text-chalk-dim">{t(`shell.${status}`)}</p>
      )}
      {(status === "notFound" || status === "noCode") && (
        <Link
          className="bg-gold text-ink border-ink rounded-full border-[3px] px-5 py-2.5 font-bold shadow-[0_4px_0_var(--color-gold-deep)]"
          href="/"
        >
          {t("common.home")}
        </Link>
      )}
    </main>
  );
}
