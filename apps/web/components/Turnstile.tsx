"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";
import { preconnect, preload } from "react-dom";
import { TURNSTILE_SITE_KEY } from "../lib/turnstile";

// Cloudflare Turnstile 위젯 (방 생성 봇 방지, ARCHITECTURE §12). 사람에게 확인이 필요할 때만 보인다(interaction-only)
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(
    el: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
      appearance: "always" | "execute" | "interaction-only";
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * 토큰을 받아 두는 위젯. token이 있으면 방 만들기를 할 수 있고, 한 번 쓴 토큰은 reset()으로 새로 받는다 (토큰은 한 번만 쓸 수 있다)
 */
export function useTurnstile() {
  // 스크립트를 일찍 받는다: 정적 내보내기 HTML의 head에 preconnect·preload가 실려 hydration과 함께 내려받기 시작한다.
  // Script(afterInteractive)는 그 뒤에 실행만 한다. 확인(토큰)이 빨리 끝날수록 방 만들기가 덜 기다린다
  preconnect("https://challenges.cloudflare.com");
  preload(SCRIPT_URL, { as: "script" });
  const container = useRef<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (window.turnstile) setLoaded(true); // 다른 페이지에서 이미 불러옴
  }, []);

  useEffect(() => {
    const el = container.current;
    if (!loaded || !el || !window.turnstile) return;
    const id = window.turnstile.render(el, {
      sitekey: TURNSTILE_SITE_KEY,
      callback: (t) => {
        setToken(t);
        setFailed(false);
      },
      "expired-callback": () => setToken(null),
      "error-callback": () => setFailed(true),
      appearance: "interaction-only",
    });
    widgetId.current = id;
    return () => {
      window.turnstile?.remove(id);
      widgetId.current = null;
    };
  }, [loaded]);

  const reset = useCallback(() => {
    setToken(null);
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, []);

  const widget = (
    <>
      <Script src={SCRIPT_URL} strategy="afterInteractive" onReady={() => setLoaded(true)} />
      <div ref={container} />
    </>
  );
  return { token, failed, reset, widget };
}
