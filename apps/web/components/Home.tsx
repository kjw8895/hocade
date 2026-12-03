"use client";

import { Button } from "./ui/Button";
import { normalizeRoomCode } from "@hocade/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent } from "react";
import { useBackgroundMusic } from "../lib/music";
import { SettingsMenu } from "./SettingsMenu";
import { useTurnstile } from "./Turnstile";
import { Input } from "./ui/Input";

// 홈의 브라우저 쪽 조각: 방 만들기, 코드로 입장 (로그인 선택 단계 없음). 방 만들기는 게임 소개 페이지도 쓴다 (M10-11).
// 홈 화면 자체(소개·하는 법·게임 카드)는 서버에서 그린다 — app/[lang]/page.tsx (SPEC M10-10)

/**
 * 홈 위쪽 설정 버튼과 배경음악 (SPEC M10-24·M10-25). 브라우저가 첫 사용자 동작 전에는 소리를 막으므로
 * 음악은 홈에서 처음 누르는 순간 시작된다 (Q93)
 */
export function HomeSettings({ className = "" }: { className?: string }) {
  useBackgroundMusic(true);
  return <SettingsMenu className={className} />;
}

/** 짧은 방 주소로 이동한다. 정적 페이지에 없는 주소라 Worker가 방 셸을 주도록 전체 이동한다 (INFRA §2) */
function goToRoom(code: string) {
  window.location.assign(`/${code}`);
}

/**
 * 방 만들기. 버튼은 처음부터 누를 수 있다: Turnstile 확인(토큰)은 백그라운드에서 1~2초 걸리는데,
 * 그 전에 누르면 "확인 중…"을 보여 주고 토큰이 오는 즉시 이어서 만든다. 토큰 검증은 서버가 하므로 봇 방지는 그대로다
 */
export function CreateRoom() {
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
      <Button
        tone="primary"
        block
        // 이름은 늘 "방 만들기"(보조 기술·E2E가 찾는 이름), 보이는 글은 진행 상태
        aria-label={t("create")}
        aria-busy={busy || waiting}
        disabled={busy}
        onClick={onClick}
      >
        {label}
      </Button>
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

export function JoinByCode() {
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
      {/* 첫 화면 높이를 아끼려고 글은 감춘다 (SPEC M10-40). 스크린리더는 읽는다 */}
      <label className="sr-only" htmlFor="room-code">
        {t("joinLabel")}
      </label>
      <div className="flex gap-2">
        <Input
          id="room-code"
          className="min-w-0 flex-1 py-2 text-center text-xl tracking-widest uppercase"
          maxLength={8}
          autoComplete="off"
          placeholder="K7QM"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setError(false);
          }}
        />
        <Button type="submit" className="shrink-0">
          {t("join")}
        </Button>
      </div>
      {error && (
        <p className="text-sm text-coral" role="alert">
          {t("badCode")}
        </p>
      )}
    </form>
  );
}
