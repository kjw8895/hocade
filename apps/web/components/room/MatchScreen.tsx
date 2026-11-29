"use client";

import type { RoomView } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, type RefObject } from "react";
import type { Locale } from "../../lib/i18n/locale";
import { games } from "@hocade/games";
import type { GameModule } from "@hocade/shared";
import { gameIntro, gameName } from "../../lib/lobby";
import { previewsStage, type SnapIn } from "../../lib/netcode";
import { useRoomStore } from "../../lib/room-store";
import { useRemainingMs } from "../../lib/useRemaining";
import type { AppMsg } from "../../lib/ws";
import { GameStage, wideStage } from "./GameStage";
import { ReactionBar } from "./Reactions";
import { FinalResult, RoundResult } from "./Results";

// 경기 화면 (ARCHITECTURE §6.2). 페이즈는 서버가 정하고 화면은 거기에 맞춰 바꾸기만 한다.
// 카운트다운 5초 → 플레이 → 라운드 결과 6초 → (다음 라운드 | 최종 결과 30초) — SPEC Q43.
// 실시간 게임(B형·사람마다 진행)은 카운트다운부터 게임 화면을 띄워 시작 위치를 보여 주고, 그 위에 설명 2초 → 3·2·1을
// 겹친다. 움직임은 playing부터다 (SPEC M5-35). 문제 풀이형은 문제가 미리 보이므로 지금처럼 설명 화면만 보여 준다

/** 카운트다운 마지막 이만큼은 설명 대신 큰 숫자 3·2·1 */
const COUNT_MS = 3_000;

export function MatchScreen({
  view,
  send,
  serverNow,
  snapSink,
}: {
  view: RoomView;
  send: (msg: AppMsg) => boolean;
  serverNow: () => number;
  /** B형 스냅샷을 받을 자리. GameStage가 라운드 동안 자기 넷코드를 꽂는다 (M4-5) */
  snapSink: RefObject<((snap: SnapIn) => void) | null>;
}) {
  const t = useTranslations("match");
  const me = useRoomStore((s) => s.me);
  const round = useRoomStore((s) => s.round);
  // B형을 가로 창에서 할 때는 가로 캔버스로, 화면 폭 제한(max-w-md)도 푼다. 라운드마다 한 번 정한다 (SPEC Q57)
  const gameId = round?.gameId;
  const roundNo = round?.round;
  const wide = useMemo(() => (gameId ? wideStage(gameId) : false), [gameId, roundNo]);
  const preview = previewsStage(games[gameId as keyof typeof games] as GameModule | undefined);
  // 게임 화면을 띄우는 페이즈: playing, 실시간 게임은 카운트다운부터
  const staged = view.phase === "playing" || (preview && view.phase === "countdown");
  const wideNow = wide && staged;

  return (
    <main
      className={`mx-auto flex h-dvh flex-col gap-4 overflow-hidden p-5 ${wideNow ? "max-w-none" : "max-w-md"}`}
      data-room-status="match"
      data-phase={view.phase}
      data-round={round?.round ?? ""}
      data-seed={round?.seed ?? ""}
    >
      <header className="text-chalk-dim flex items-center gap-2 text-sm">
        <span className="text-chalk font-bold tracking-widest">{view.code}</span>
        {round && (
          <span>· {t("progress", { round: round.round, total: view.settings.rounds.length })}</span>
        )}
      </header>

      {/*
        반응 보내기는 경기 네 페이즈 모두 같은 자리(화면 위쪽)에 둔다 (M3-11).
        아래쪽은 TouchControls가 화면 너비 전체를 fixed로 쓰므로 거기 두면 조작과 겹친다.
        받은 반응(ReactionOverlay)도 위쪽에 뜬다 (SPEC Q30)
      */}
      <ReactionBar send={send} />

      {view.phase === "countdown" && !preview && <Countdown view={view} serverNow={serverNow} />}
      {staged &&
        (round && me ? (
          // 카운트다운 → playing에서 같은 자리·같은 GameStage를 쓴다: 씬을 다시 만들지 않는다
          <div className="relative flex min-h-0 flex-1 flex-col">
            <GameStage
              view={view}
              round={round}
              me={me}
              send={send}
              serverNow={serverNow}
              snapSink={snapSink}
              wide={wide}
              live={view.phase === "playing"}
            />
            {view.phase === "countdown" && <CountdownOverlay view={view} serverNow={serverNow} />}
          </div>
        ) : (
          // 재접속하면 서버가 round를 다시 보내므로(room/match.ts resendRound) 보통은 바로 지나간다.
          // 배포로 이 빌드에 없는 게임이 뽑힌 라운드처럼 round를 못 받는 경우에 이 화면이 남는다
          <Waiting>{t("waitingRound")}</Waiting>
        ))}
      {view.phase === "roundResult" && <RoundResult view={view} me={me} />}
      {view.phase === "final" && <FinalResult view={view} me={me} send={send} />}
    </main>
  );
}

/**
 * 카운트다운: 남은 초와 이번 게임 설명 (이름·목표·조작법, M3-10).
 * 문구는 게임마다 자기 i18n에 둔다 (packages/games/<id>/i18n.ts)
 */
function Countdown({ view, serverNow }: { view: RoomView; serverNow: () => number }) {
  const ms = useRemainingMs(view.endsAt, serverNow);
  const seconds = Math.max(1, Math.ceil(ms / 1000));

  return (
    <section
      className="flex flex-1 flex-col items-center justify-center gap-3 text-center"
      data-testid="countdown"
    >
      <BigNumber seconds={seconds} />
      <Intro view={view} />
    </section>
  );
}

/**
 * 실시간 게임 카운트다운: 게임 화면 위에 겹친다. 처음 2초는 설명, 마지막 3초는 큰 숫자 3·2·1 (SPEC M5-35).
 * 조작은 막지 않는다 — 화면 뒤 입력은 playing 전까지 버려진다 (GameStage live)
 */
function CountdownOverlay({ view, serverNow }: { view: RoomView; serverNow: () => number }) {
  const ms = useRemainingMs(view.endsAt, serverNow);
  const counting = ms <= COUNT_MS;
  return (
    <section
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 text-center"
      data-testid="countdown"
      data-stage-preview
    >
      {counting ? (
        <BigNumber seconds={Math.max(1, Math.ceil(ms / 1000))} />
      ) : (
        <div className="bg-ground/85 flex flex-col items-center gap-3 rounded-2xl px-4 py-5">
          <Intro view={view} />
        </div>
      )}
    </section>
  );
}

function BigNumber({ seconds }: { seconds: number }) {
  return (
    <p
      className="text-gold text-8xl leading-none font-bold tabular-nums"
      style={{ WebkitTextStroke: "4px var(--color-ink)", paintOrder: "stroke fill" }}
      data-seconds={seconds}
    >
      {seconds}
    </p>
  );
}

/** 게임 이름·목표·조작법과 인원 */
function Intro({ view }: { view: RoomView }) {
  const t = useTranslations("match");
  const lang = useLocale() as Locale;
  const round = useRoomStore((s) => s.round);
  const intro = round ? gameIntro(round.gameId, lang) : null;
  return (
    <>
      <h2 className="text-2xl font-bold">{round ? gameName(round.gameId, lang) : ""}</h2>
      {intro && (
        <div
          className="bg-ground-up border-ink flex flex-col gap-2 rounded-2xl border-[3px] px-4 py-3"
          data-testid="game-intro"
        >
          <p className="font-bold">{intro.goal}</p>
          <p className="text-chalk-dim text-sm">{intro.howTo}</p>
        </div>
      )}
      <p className="text-chalk-dim text-sm">
        {view.players.length === 1 ? t("solo") : t("playerCount", { count: view.players.length })}
      </p>
    </>
  );
}

function Waiting({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-chalk-dim flex flex-1 items-center justify-center text-center">
      {children}
    </div>
  );
}
