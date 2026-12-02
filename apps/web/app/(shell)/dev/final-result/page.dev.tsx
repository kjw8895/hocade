"use client";

import type { RankEntry, RoomView } from "@hocade/shared";
import { useEffect, useState } from "react";
import { FinalResult } from "../../../../components/room/Results";
import { useRoomStore } from "../../../../lib/room-store";

// 최종 결과 데모 (SPEC M10-31): 서버 없이 시상대·목록·캐릭터·왕관을 본다.
// ?players=N(2~12, 기본 6), &tie=1(1·2번째 공동 1등), &left=1(3번째가 방을 나감), &me=k(k번째가 나, 기본 1)
const NAMES = [
  "민지",
  "준호",
  "서연",
  "도윤",
  "하은",
  "지우",
  "아주긴닉네임열두글자까지",
  "시우",
  "유나",
  "건우",
  "Alexander",
  "채원",
];

function demo(query: URLSearchParams): { view: RoomView; ranking: RankEntry[]; me: string } {
  const n = Math.min(12, Math.max(2, Number(query.get("players")) || 6));
  const values = Array.from({ length: n }, (_, i) => 3 * (n - 1) - 2 * i);
  if (query.get("tie") === "1") values[1] = values[0]!;
  const ranking = values.map((value, i) => ({
    playerId: `p${i}`,
    value,
    rank: 1 + values.filter((v) => v > value).length,
  }));
  const gone = query.get("left") === "1" ? "p2" : null;
  const players = ranking
    .filter((e) => e.playerId !== gone)
    .map((e, k) => ({
      id: e.playerId,
      nickname: NAMES[Number(e.playerId.slice(1))]!,
      index: k,
      connected: true,
    }));
  const me = `p${Number(query.get("me") ?? 1)}`;
  return {
    view: {
      code: "DEMO",
      phase: "final",
      endsAt: null,
      hostId: "p0",
      players,
      settings: {
        capacity: 12,
        rounds: ["gugudan", "flags", "odd-tile"],
        difficulty: "normal",
        excluded: [],
      },
    },
    ranking,
    me,
  };
}

export default function FinalResultDemoPage() {
  const [state, setState] = useState<ReturnType<typeof demo> | null>(null);

  useEffect(() => {
    const d = demo(new URLSearchParams(window.location.search));
    const scores = Object.fromEntries(d.ranking.map((e) => [e.playerId, e.value]));
    const history = [1, 2, 3].map((round) => ({ round, gameId: "gugudan", ranking: d.ranking }));
    useRoomStore.setState({ result: { ranking: d.ranking, scores }, history });
    setState(d);
    return () => useRoomStore.getState().reset();
  }, []);

  if (!state) return null;
  return (
    // 경기 화면(MatchScreen)과 같은 폭·높이 고정 (dev 레이아웃 여백 3rem을 뺀다)
    <div className="mx-auto flex h-[calc(100dvh-3rem)] max-w-md flex-col overflow-hidden">
      <FinalResult view={state.view} me={state.me} send={() => true} />
    </div>
  );
}
