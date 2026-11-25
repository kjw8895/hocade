"use client";

import { useEffect } from "react";
import { ensureGuest } from "../lib/guest";

/** 모든 페이지에서 방문 시 게스트 토큰을 확보·갱신한다. 화면에는 아무것도 그리지 않는다 */
export function GuestInit() {
  useEffect(() => {
    ensureGuest().catch(() => {
      // next dev처럼 /api가 없는 환경. 방 입장 시(M2-6) 다시 시도한다
    });
  }, []);
  return null;
}
