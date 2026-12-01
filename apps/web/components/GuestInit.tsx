"use client";

import { useEffect } from "react";
import { ensureGuest } from "../lib/guest";
import { syncLocaleCookie } from "../lib/i18n/locale";

/**
 * 모든 페이지에서 방문 시 게스트 토큰을 확보·갱신하고, 고른 언어를 쿠키에 맞춘다 (SPEC M10-16).
 * 화면에는 아무것도 그리지 않는다
 */
export function GuestInit() {
  useEffect(() => {
    syncLocaleCookie();
    ensureGuest().catch(() => {
      // next dev처럼 /api가 없는 환경. 방 입장 시(M2-6) 다시 시도한다
    });
  }, []);
  return null;
}
