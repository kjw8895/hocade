"use client";

import { texts } from "@hocade/games";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  fetchDaily,
  formatCountdown,
  formatDailyTime,
  type DailyBoard,
  type DailyRankRow,
} from "../lib/daily";
import type { Locale } from "../lib/i18n/locale";

// 홈의 오늘의 도전 (SPEC M10-9, 시안 C 시상대형): 오늘 게임, 1~3위 시상대, 도전하기, 다음 도전까지 남은 시간.
// 홈은 정적 페이지라 순위는 브라우저에서 받는다 (GET /api/daily, 60초 엣지 캐시). 못 받으면 섹션을 그리지 않는다

/** 받침: 보이는 자리는 2·1·3 (최종 결과 시상대와 같은 색, lib/podium) */
const STEPS = [
  { rank: 2, className: "bg-silver h-12" },
  { rank: 1, className: "bg-gold h-[4.5rem]" },
  { rank: 3, className: "bg-bronze h-9" },
] as const;

export function DailyChallenge() {
  const t = useTranslations("daily");
  const tDifficulty = useTranslations("difficulty");
  const lang = useLocale() as Locale;
  const [board, setBoard] = useState<DailyBoard | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    fetchDaily()
      .then((b) => alive && setBoard(b))
      .catch(() => undefined);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      clearInterval(tick);
    };
  }, []);

  if (!board) return null;
  const { challenge, top } = board;
  const name = texts[challenge.gameId][lang].name;

  return (
    <section
      className="bg-ground-up border-ink mx-auto flex w-full max-w-sm flex-col gap-3 rounded-2xl border-[3px] p-4 text-center shadow-[0_4px_0_var(--color-ink)]"
      data-section="daily"
      data-game={challenge.gameId}
    >
      <h2 className="text-lg font-bold">
        {t("title")} <span className="text-chalk-dim font-normal">· {name}</span>{" "}
        <span className="bg-coral text-ink border-ink rounded-md border-2 px-1.5 align-[2px] text-xs font-bold">
          {tDifficulty(challenge.difficulty)}
        </span>
      </h2>

      {top.length === 0 ? (
        <p className="text-chalk-dim py-4 text-sm" data-testid="daily-empty">
          {t("empty")}
        </p>
      ) : (
        <ol className="grid grid-cols-3 items-end gap-1.5" data-testid="daily-top">
          {STEPS.map(({ rank, className }) => (
            <Spot key={rank} rank={rank} row={top[rank - 1]} className={className} />
          ))}
        </ol>
      )}

      <Link
        href={`/${lang}/daily`}
        className="bg-gold text-ink min-h-11 rounded-3xl px-5 py-2.5 text-lg font-bold shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.6),inset_0_-4px_0_var(--color-gold-deep)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
        data-testid="daily-play"
      >
        {t("play")}
      </Link>
      <p className="text-chalk-faint text-xs tabular-nums">
        {t("nextIn", { time: formatCountdown(challenge.nextAt - now) })}
      </p>
    </section>
  );
}

function Spot({ rank, row, className }: { rank: number; row?: DailyRankRow; className: string }) {
  return (
    // 문서 순서는 1·2·3이 아니라 보이는 순서(2·1·3)다. 스크린리더는 data-rank와 순위 숫자로 읽는다
    <li className="flex min-w-0 flex-col items-center gap-1" data-rank={rank}>
      {row ? (
        <>
          <span className="max-w-full truncate text-sm font-bold">{row.nickname}</span>
          <span className="text-sm font-bold tabular-nums">{formatDailyTime(row.timeMs)}</span>
        </>
      ) : (
        <span className="text-chalk-faint text-sm">-</span>
      )}
      <div
        className={`border-ink text-ink flex w-full items-center justify-center rounded-t-lg rounded-b-sm border-[3px] text-xl font-black ${className}`}
      >
        {rank}
      </div>
    </li>
  );
}
