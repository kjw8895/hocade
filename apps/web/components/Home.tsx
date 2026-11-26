"use client";

import { normalizeRoomCode } from "@hocade/shared";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { useTurnstile } from "./Turnstile";

/** public/logo.webp의 실제 픽셀 크기. 그림을 바꾸면 같이 고친다 (자리를 미리 잡아 화면이 밀리지 않게) */
const LOGO_SIZE = { width: 726, height: 601 };

// 홈: 방 만들기, 코드로 입장 (로그인 선택 단계 없음). 문구는 M6-1에서 next-intl로 옮긴다

/** 짧은 방 주소로 이동한다. 정적 페이지에 없는 주소라 Worker가 방 셸을 주도록 전체 이동한다 (INFRA §2) */
function goToRoom(code: string) {
  window.location.assign(`/${code}`);
}

export function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-10 p-6">
      <h1 className="flex justify-center">
        {/* 로고 그림 (docs/ART.md §5). 정적 내보내기라 next.config의 images.unoptimized로 원본 그대로 나간다 */}
        <Image
          src="/logo.webp"
          alt="hocade"
          width={LOGO_SIZE.width}
          height={LOGO_SIZE.height}
          priority
          className="h-auto w-full max-w-80"
        />
      </h1>
      <CreateRoom />
      <JoinByCode />
    </main>
  );
}

function CreateRoom() {
  const turnstile = useTurnstile();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!turnstile.token) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnstileToken: turnstile.token }),
      });
      if (res.ok) {
        const { code } = (await res.json()) as { code: string };
        goToRoom(code);
        return;
      }
      setError(res.status === 429 ? "잠시 후 다시 만들어 주세요." : "방을 만들지 못했어요.");
    } catch {
      setError("방을 만들지 못했어요.");
    }
    turnstile.reset(); // 토큰은 한 번만 쓸 수 있다
    setBusy(false);
  }

  const ready = turnstile.token !== null && !busy;
  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        className="bg-gold text-ink border-ink min-h-11 rounded-full border-[3px] py-3.5 text-lg font-bold shadow-[0_4px_0_var(--color-gold-deep)] active:translate-y-1 active:shadow-none disabled:opacity-40"
        disabled={!ready}
        onClick={create}
      >
        방 만들기
      </button>
      {turnstile.widget}
      {turnstile.failed && (
        <p className="text-sm text-coral">봇 확인에 실패했어요. 새로고침해 주세요.</p>
      )}
      {error && (
        <p className="text-sm text-coral" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function JoinByCode() {
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const code = normalizeRoomCode(input);
    if (!code) {
      setError(true);
      return;
    }
    goToRoom(code);
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <label className="text-chalk-dim text-sm" htmlFor="room-code">
        방 코드로 들어가기
      </label>
      <div className="flex gap-2">
        <input
          id="room-code"
          className="bg-ground-up border-ink text-chalk min-w-0 flex-1 rounded-xl border-2 px-4 py-3 text-center text-2xl tracking-widest uppercase"
          maxLength={8}
          autoComplete="off"
          placeholder="K7QM"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(false);
          }}
        />
        <button
          type="submit"
          className="bg-ground-up border-ink text-chalk rounded-xl border-2 px-5 font-bold"
        >
          입장
        </button>
      </div>
      {error && (
        <p className="text-sm text-coral" role="alert">
          코드는 4자리예요. (0·O·1·I·L은 쓰지 않아요)
        </p>
      )}
    </form>
  );
}
