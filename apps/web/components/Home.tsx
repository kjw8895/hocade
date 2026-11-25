"use client";

import { normalizeRoomCode } from "@hocade/shared";
import { useState, type FormEvent } from "react";
import { useTurnstile } from "./Turnstile";

// 홈: 방 만들기, 코드로 입장 (로그인 선택 단계 없음). 문구는 M6-1에서 next-intl로 옮긴다

/** 짧은 방 주소로 이동한다. 정적 페이지에 없는 주소라 Worker가 방 셸을 주도록 전체 이동한다 (INFRA §2) */
function goToRoom(code: string) {
  window.location.assign(`/${code}`);
}

export function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-10 p-6">
      <h1 className="text-center text-4xl font-bold">hocade</h1>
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
        className="rounded-xl bg-slate-900 py-4 text-lg font-bold text-white disabled:opacity-40"
        disabled={!ready}
        onClick={create}
      >
        방 만들기
      </button>
      {turnstile.widget}
      {turnstile.failed && (
        <p className="text-sm text-red-600">봇 확인에 실패했어요. 새로고침해 주세요.</p>
      )}
      {error && (
        <p className="text-sm text-red-600" role="alert">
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
      <label className="text-sm text-slate-600" htmlFor="room-code">
        방 코드로 들어가기
      </label>
      <div className="flex gap-2">
        <input
          id="room-code"
          className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-3 text-center text-2xl tracking-widest uppercase"
          maxLength={8}
          autoComplete="off"
          placeholder="K7QM"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(false);
          }}
        />
        <button type="submit" className="rounded-xl bg-slate-200 px-5 font-bold">
          입장
        </button>
      </div>
      {error && (
        <p className="text-sm text-red-600" role="alert">
          코드는 4자리예요. (0·O·1·I·L은 쓰지 않아요)
        </p>
      )}
    </form>
  );
}
