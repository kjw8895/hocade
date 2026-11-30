"use client";

import { RANDOM_GAME } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/i18n/locale";
import {
  GAME_OPTION_IDS,
  gameIconSrc,
  gameName,
  isDifficultyFixed,
  isRegisteredGame,
} from "../../lib/lobby";

// 로비 라운드 게임 목록과 고르기 시트 (SPEC M5-57). 셀렉트 박스는 이름만 보여 처음 보는 게임을 알 수 없어서
// 라운드마다 선 그림 아이콘 + 이름 + 한 줄 소개(gameAbout.<id>.summary, 소개 페이지와 같은 문구)를 보여 준다.
// 방장은 라운드 줄을 눌러 시트(<dialog>)에서 고르고, 참가자는 같은 줄을 읽기 전용으로 본다

/** 아이콘 + 이름(+ 난이도 고정 배지) + 한 줄 소개. 라운드 줄과 시트 선택지가 같이 쓴다 */
function GameFace({ id, blocked = false }: { id: string; blocked?: boolean }) {
  const t = useTranslations("lobby");
  const tGame = useTranslations("game");
  const about = useTranslations("gameAbout");
  const lang = useLocale() as Locale;
  const name = id === RANDOM_GAME ? tGame("random") : gameName(id, lang);
  const summary =
    id === RANDOM_GAME
      ? tGame("randomSummary")
      : isRegisteredGame(id)
        ? about(`${id}.summary`)
        : null;
  return (
    <>
      <Image src={gameIconSrc(id)} alt="" width={48} height={48} className="size-12 shrink-0" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className={`flex items-center gap-1.5 font-bold ${blocked ? "text-coral" : ""}`}>
          {name}
          {/* 난이도가 하나뿐인 게임은 방 난이도를 무시한다 (SPEC Q3) */}
          {isDifficultyFixed(id) && (
            <span
              className="text-chalk-dim border-chalk-faint rounded border px-1 text-[11px] font-normal whitespace-nowrap"
              data-fixed-difficulty
            >
              {t("fixedDifficulty")}
            </span>
          )}
        </span>
        {summary && (
          <span className="text-chalk-dim text-xs leading-snug whitespace-pre-line">{summary}</span>
        )}
      </span>
    </>
  );
}

const ROW = "flex w-full items-center gap-3 px-3 py-2.5 text-left";

/**
 * 라운드별 게임 목록. onPick이 있으면(방장) 줄이 버튼이 되고, 누르면 시트가 열린다.
 * blocked는 지금 인원으로 할 수 없는 라운드 번호 (SPEC Q15)
 */
export function RoundGames({
  rounds,
  blocked = new Set(),
  onPick,
}: {
  rounds: string[];
  blocked?: Set<number>;
  onPick?: (round: number, gameId: string) => void;
}) {
  const t = useTranslations("lobby");
  const tGame = useTranslations("game");
  const lang = useLocale() as Locale;
  const [open, setOpen] = useState<number | null>(null);

  return (
    <>
      <ol className="bg-ground-up divide-ground-deep flex flex-col divide-y-2 overflow-hidden rounded-2xl">
        {rounds.map((gameId, i) => {
          const isBlocked = blocked.has(i);
          const label = t("roundGameValue", {
            n: i + 1,
            name: gameId === RANDOM_GAME ? tGame("random") : gameName(gameId, lang),
          });
          const body = (
            <>
              <span className="text-gold w-6 shrink-0 text-xs font-extrabold">
                {t("roundShort", { n: i + 1 })}
              </span>
              <GameFace id={gameId} blocked={isBlocked} />
            </>
          );
          return (
            <li
              key={i}
              data-round={i}
              data-game={gameId}
              data-blocked={isBlocked || undefined}
              className={isBlocked ? "ring-coral ring-2 ring-inset" : ""}
            >
              {onPick ? (
                <button
                  type="button"
                  className={`${ROW} hover:bg-ground focus-visible:outline-gold focus-visible:outline-2 focus-visible:-outline-offset-2`}
                  aria-label={label}
                  aria-haspopup="dialog"
                  onClick={() => setOpen(i)}
                >
                  {body}
                  <span className="text-chalk-faint text-xl" aria-hidden>
                    ›
                  </span>
                </button>
              ) : (
                <div className={ROW}>{body}</div>
              )}
            </li>
          );
        })}
      </ol>
      {onPick && (
        <PickSheet
          round={open}
          current={open === null ? null : (rounds[open] ?? null)}
          onClose={() => setOpen(null)}
          onPick={(gameId) => {
            if (open !== null) onPick(open, gameId);
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

/**
 * 게임 고르기 시트. 모달 <dialog>라 포커스 가두기·Esc 닫기·뒤 화면 비활성은 브라우저가 한다.
 * 좁은 화면은 아래에서 올라오는 시트, 넓은 화면은 가운데 창
 */
function PickSheet({
  round,
  current,
  onClose,
  onPick,
}: {
  round: number | null;
  current: string | null;
  onClose: () => void;
  onPick: (gameId: string) => void;
}) {
  const t = useTranslations("lobby");
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (round !== null && !dialog.open) dialog.showModal();
    if (round === null && dialog.open) dialog.close();
  }, [round]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="pick-game-title"
      data-testid="game-picker"
      // Esc로 닫혀도 상태를 맞춘다
      onClose={onClose}
      // 바깥(backdrop)을 누르면 닫는다. 대화상자 안쪽 클릭은 target이 자식이다
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="bg-ground-deep text-chalk m-0 mt-auto max-h-[85dvh] w-full max-w-none flex-col rounded-t-3xl p-0 backdrop:bg-black/60 open:flex sm:m-auto sm:max-w-md sm:rounded-3xl"
    >
      {/* 닫혀 있을 때는 내용을 그리지 않는다 (게임 10개 × 라운드 목록이 DOM에 늘 남지 않게) */}
      {round !== null && (
        <>
          <div className="flex items-center justify-between px-5 pt-4 pb-2">
            <h2 id="pick-game-title" className="font-bold">
              {t("pickGame", { n: round + 1 })}
            </h2>
            <button
              type="button"
              className="text-chalk-dim -mr-2 flex size-11 items-center justify-center text-xl"
              aria-label={t("close")}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
          <ul className="divide-ground-up flex flex-col divide-y overflow-y-auto px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {GAME_OPTION_IDS.map((id) => {
              const selected = id === current;
              return (
                <li key={id}>
                  <button
                    type="button"
                    data-game-option={id}
                    aria-current={selected || undefined}
                    className={`${ROW} hover:bg-ground my-1 rounded-xl ${selected ? "bg-ground ring-gold ring-2 ring-inset" : ""}`}
                    onClick={() => onPick(id)}
                  >
                    <GameFace id={id} />
                    <span className="text-gold w-5 font-extrabold" aria-hidden>
                      {selected ? "✓" : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </dialog>
  );
}
