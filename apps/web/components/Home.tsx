"use client";

import { normalizeRoomCode } from "@hocade/shared";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useState, type FormEvent } from "react";
import { LanguageSwitch } from "./LanguageSwitch";
import { useTurnstile } from "./Turnstile";

/** public/logo.webp의 실제 픽셀 크기. 그림을 바꾸면 같이 고친다 (자리를 미리 잡아 화면이 밀리지 않게) */
const LOGO_SIZE = { width: 726, height: 601 };

// 홈: 방 만들기, 코드로 입장 (로그인 선택 단계 없음)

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
      <LanguageSwitch />
    </main>
  );
}

/**
 * 방 만들기. 버튼은 처음부터 누를 수 있다: Turnstile 확인(토큰)은 백그라운드에서 1~2초 걸리는데,
 * 그 전에 누르면 "확인 중…"을 보여 주고 토큰이 오는 즉시 이어서 만든다. 토큰 검증은 서버가 하므로 봇 방지는 그대로다
 */
function CreateRoom() {
  const t = useTranslations("home");
  const turnstile = useTurnstile();
  /** 눌렀지만 토큰을 기다리는 중 */
  const [waiting, setWaiting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(token: string) {
    setWaiting(false);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ turnstileToken: token }),
      });
      if (res.ok) {
        const { code } = (await res.json()) as { code: string };
        goToRoom(code);
        return;
      }
      setError(res.status === 429 ? t("rateLimited") : t("createFailed"));
    } catch {
      setError(t("createFailed"));
    }
    turnstile.reset(); // 토큰은 한 번만 쓸 수 있다
    setBusy(false);
  }

  // 기다리던 중 토큰이 오면 바로 만든다
  const { token, failed } = turnstile;
  useEffect(() => {
    if (waiting && token) void create(token);
    // create는 렌더마다 새로 만들어지지만 token·waiting이 바뀔 때만 부르면 된다
  }, [waiting, token]);
  // 확인이 실패하면 기다리기를 멈춘다 (실패 안내는 아래에 나온다)
  useEffect(() => {
    if (failed) setWaiting(false);
  }, [failed]);

  function onClick() {
    if (busy || waiting) return;
    if (token) void create(token);
    else setWaiting(true);
  }

  const label = busy ? t("creating") : waiting ? t("verifying") : t("create");
  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        // 이름은 늘 "방 만들기"(보조 기술·E2E가 찾는 이름), 보이는 글은 진행 상태
        aria-label={t("create")}
        aria-busy={busy || waiting}
        className="bg-gold text-ink border-ink min-h-11 rounded-full border-[3px] py-3.5 text-lg font-bold shadow-[0_4px_0_var(--color-gold-deep)] active:translate-y-1 active:shadow-none disabled:opacity-40"
        disabled={busy}
        onClick={onClick}
      >
        {label}
      </button>
      {turnstile.widget}
      {turnstile.failed && <p className="text-sm text-coral">{t("turnstileFailed")}</p>}
      {error && (
        <p className="text-sm text-coral" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function JoinByCode() {
  const t = useTranslations("home");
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
        {t("joinLabel")}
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
          {t("join")}
        </button>
      </div>
      {error && (
        <p className="text-sm text-coral" role="alert">
          {t("badCode")}
        </p>
      )}
    </form>
  );
}
