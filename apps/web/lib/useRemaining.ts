"use client";

import { useEffect, useState } from "react";

/** 남은 시간을 다시 재는 간격. 1초 숫자와 진행 바에 충분하고, 프레임마다 다시 그리지 않는다 */
const TICK_MS = 100;

/**
 * 서버가 정한 마감(endsAt)까지 남은 ms. 시간 동기화 오프셋을 반영한 serverNow()를 쓴다 (SPEC Q44).
 * 판정은 서버가 하므로 이 값은 표시용이다 — 0에 닿아도 화면만 멈추고 전환은 서버 patch가 한다.
 */
export function useRemainingMs(endsAt: number | null, serverNow: () => number): number {
  const [ms, setMs] = useState(() => remaining(endsAt, serverNow));

  useEffect(() => {
    setMs(remaining(endsAt, serverNow));
    if (endsAt === null) return;
    const id = setInterval(() => setMs(remaining(endsAt, serverNow)), TICK_MS);
    return () => clearInterval(id);
  }, [endsAt, serverNow]);

  return ms;
}

function remaining(endsAt: number | null, serverNow: () => number): number {
  return endsAt === null ? 0 : Math.max(0, endsAt - serverNow());
}
