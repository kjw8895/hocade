"use client";

import type { GameManifest, RoomView } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef } from "react";
import type { Locale } from "../../lib/i18n/locale";
import { games } from "@hocade/games";
import { COUNT_FROM_MS, gameGroup, ROUND_RESULT_MS, STAGE_READY_MS } from "@hocade/shared";
import { gameIntro, gameName } from "../../lib/lobby";
import type { StageSink } from "../../lib/netcode";
import { useBackgroundMusic } from "../../lib/music";
import { useRoomStore } from "../../lib/room-store";
import { playSound } from "../../lib/sound";
import { useRemainingMs } from "../../lib/useRemaining";
import type { AppMsg } from "../../lib/ws";
import { SettingsMenu } from "../SettingsMenu";
import { GameStage, prefetchStage, wideStage } from "./GameStage";
import { ReactionBar, ReactionOverlay } from "./Reactions";
import { FinalResult, RoundResult } from "./Results";

// 경기 화면 (ARCHITECTURE §6.2). 페이즈는 서버가 정하고 화면은 거기에 맞춰 바꾸기만 한다.
// 카운트다운 → 플레이 → 라운드 결과 6초 → (다음 라운드 | 최종 결과 30초) — SPEC Q43.
// 카운트다운은 **게임 설명 10초**이고, 실시간형 게임(한 무대형·각자 진행형)은 그 뒤에 **준비 3초**가 따로 붙는다
// (SPEC M5-35·M5-37·M5-42). 길이는 서버가 정하고(room/match.ts countdownMs) 화면은 남은 시간으로 가른다:
//   설명 화면 — 큰 숫자는 마지막 COUNT_FROM_MS(5초)부터. 그 전에는 설명을 읽는 시간이라 숫자가 없다
//   준비 화면(실시간만) — 마지막 STAGE_READY_MS(3초). 게임 화면을 띄우고 3·2·1을 겹쳐 다같이 준비한다.
//   움직임은 playing부터다
// 게임에 공개 시간(manifest.revealSec, 눈치 숫자)이 있으면 라운드 결과 페이즈 앞부분이 공개다 (SPEC M5-62):
//   결과 마감 − ROUND_RESULT_MS(6초)까지는 플레이하던 게임 화면을 그대로 두고 씬이 라운드 순위를 받아 연출하고,
//   남은 6초에 결과 화면을 보여 준다. 길이는 서버가 정한다(room/match.ts, shared roundResultMs)

export function MatchScreen({
  view,
  send,
  serverNow,
  sink,
}: {
  view: RoomView;
  send: (msg: AppMsg) => boolean;
  serverNow: () => number;
  /** 한 무대형 스냅샷을 받을 자리. GameStage가 라운드 동안 자기 넷코드를 꽂는다 (M4-5) */
  sink: StageSink;
}) {
  const t = useTranslations("match");
  const me = useRoomStore((s) => s.me);
  const round = useRoomStore((s) => s.round);
  // 한 무대형을 가로 창에서 할 때는 가로 캔버스로, 화면 폭 제한(max-w-md)도 푼다. 라운드마다 한 번 정한다 (SPEC Q57)
  const gameId = round?.gameId;
  const roundNo = round?.round;
  const wide = useMemo(() => (gameId ? wideStage(gameId) : false), [gameId, roundNo]);
  // 설명 화면 동안 게임 화면 코드를 미리 받는다 (SPEC M10-3). round는 카운트다운 시작에 온다
  useEffect(() => {
    if (gameId) prefetchStage(gameId);
  }, [gameId, roundNo]);
  usePhaseSounds(view, me);
  // 경기 중에는 배경음악을 끄고 최종 결과에서만 튼다 (SPEC M10-24, Q93)
  useBackgroundMusic(view.phase === "final");
  const gameManifest = games[gameId as keyof typeof games]?.manifest as GameManifest | undefined;
  const preview = gameGroup(gameManifest) === "live";
  const countdownMs = useRemainingMs(view.phase === "countdown" ? view.endsAt : null, serverNow);
  // 게임 화면을 띄우는 때: playing, 실시간 게임은 카운트다운 마지막 3·2·1부터
  const ready = preview && view.phase === "countdown" && countdownMs <= STAGE_READY_MS;
  // 설명 화면의 숫자는 **설명이 끝나는 시각**까지 센다. 플레이 시작까지 재면 실시간 게임은 설명 중에 5·4만
  // 보이고 3부터 게임 화면으로 넘어간다 (M5-42 사용자 지적)
  const introEndsAt = view.endsAt === null ? null : view.endsAt - (preview ? STAGE_READY_MS : 0);
  // 공개 중: 라운드 결과 페이즈인데 결과 화면 6초보다 많이 남았다 (SPEC M5-62)
  const resultMs = useRemainingMs(view.phase === "roundResult" ? view.endsAt : null, serverNow);
  const revealing =
    gameManifest?.revealSec !== undefined &&
    view.phase === "roundResult" &&
    resultMs > ROUND_RESULT_MS;
  const result = useRoomStore((s) => s.result);
  const staged = view.phase === "playing" || ready || revealing;
  const wideNow = wide && staged;

  // 여백은 노치·홈 인디케이터만큼 넓힌다 (viewport-fit=cover, SPEC M5-23). 가로로 넓게 그리는 한 무대형(Q57)은
  // max-w-none이라 화면 끝까지 가므로 가로 노치에 무대가 가리지 않게 좌우도 넓힌다.
  // 글자 선택·길게 누르기 메뉴는 막는다: 조작부 틀은 터치가 통과하므로(pointer-events-none) 엄지가 조이스틱·버튼 원 밖에
  // 닿으면 경기 화면에 떨어지고, iOS가 그걸 길게 누르기로 보고 방 코드·남은 시간 글자를 선택했다 (SPEC M5-77)
  return (
    <main
      className={`mx-auto flex h-dvh flex-col gap-4 overflow-hidden select-none [-webkit-touch-callout:none] pt-5 pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] ${wideNow ? "max-w-none" : "max-w-md"}`}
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
        <SettingsMenu className="ml-auto" language={false} />
      </header>

      {/*
        반응 보내기는 라운드 결과(공개 구간 포함)·최종 결과에서만 머리말 아래에 나온다 (SPEC Q30, M7-14).
        카운트다운·플레이 중에는 ReactionBar가 스스로 그리지 않아 게임 화면 높이가 그대로다.
        받은 반응은 결과표 줄의 닉네임 오른쪽(ReactionBubble)에 뜨고, 줄이 없는 공개 구간·1인 결과에서만 위쪽(ReactionOverlay)에 뜬다
      */}
      <ReactionBar send={send} />
      {(revealing || view.players.length === 1) && <ReactionOverlay />}

      {view.phase === "countdown" && !ready && (
        <Countdown view={view} endsAt={introEndsAt} serverNow={serverNow} />
      )}
      {staged &&
        (round && me ? (
          // 카운트다운 → playing → 공개에서 같은 자리·같은 GameStage를 쓴다: 씬을 다시 만들지 않는다
          <div className="relative flex min-h-0 flex-1 flex-col">
            <GameStage
              view={view}
              round={round}
              me={me}
              send={send}
              serverNow={serverNow}
              sink={sink}
              wide={wide}
              live={view.phase === "playing"}
              revealing={revealing}
              ranking={view.phase === "roundResult" ? (result?.ranking ?? null) : null}
            />
            {view.phase === "countdown" && <CountdownOverlay view={view} serverNow={serverNow} />}
          </div>
        ) : (
          // 재접속하면 서버가 round를 다시 보내므로(room/match.ts resendRound) 보통은 바로 지나간다.
          // 배포로 이 빌드에 없는 게임이 뽑힌 라운드처럼 round를 못 받는 경우에 이 화면이 남는다
          <Waiting>{t("waitingRound")}</Waiting>
        ))}
      {view.phase === "roundResult" && !revealing && <RoundResult view={view} me={me} />}
      {view.phase === "final" && <FinalResult view={view} me={me} send={send} />}
    </main>
  );
}

/**
 * 게임 설명 화면 10초: 이름·목표·조작법 (M3-10)과 마지막 5초의 큰 숫자.
 * 문구는 게임마다 자기 i18n에 둔다 (packages/games/<id>/i18n.ts)
 */
function Countdown({
  view,
  endsAt,
  serverNow,
}: {
  view: RoomView;
  /** 설명이 끝나는 시각 (실시간 게임은 플레이 시작보다 STAGE_READY_MS 이르다) */
  endsAt: number | null;
  serverNow: () => number;
}) {
  const ms = useRemainingMs(endsAt, serverNow);

  return (
    <section
      className="flex flex-1 flex-col items-center justify-center gap-3 text-center"
      data-testid="countdown"
    >
      {/* 숫자는 마지막 5초부터 (M5-42 사용자 결정). 그 전에는 자리만 잡아 둬 설명이 위아래로 움직이지 않는다 */}
      {ms <= COUNT_FROM_MS ? (
        <BigNumber seconds={Math.max(1, Math.ceil(ms / 1000))} />
      ) : (
        <p className="text-8xl leading-none" aria-hidden>
          {"\u00a0"}
        </p>
      )}
      <Intro view={view} />
    </section>
  );
}

/**
 * 실시간 게임 카운트다운 마지막 3초: 게임 화면 위에 3·2·1만 겹친다 (설명은 앞 5초 설명 화면에서 봤다, SPEC M5-37).
 * 조작은 막지 않는다 — 화면 뒤 입력은 playing 전까지 버려진다 (GameStage live)
 */
function CountdownOverlay({ view, serverNow }: { view: RoomView; serverNow: () => number }) {
  const ms = useRemainingMs(view.endsAt, serverNow);
  return (
    <section
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 px-4 text-center"
      data-testid="countdown"
      data-stage-preview
    >
      <BigNumber seconds={Math.max(1, Math.ceil(ms / 1000))} />
    </section>
  );
}

/**
 * 페이즈가 바뀔 때 소리 (SPEC M10-5): 시작, 라운드 끝, 최종 1위(여럿일 때만).
 * 화면이 처음 붙을 때(재접속·경기 중 입장)는 바뀐 것이 아니라 울리지 않는다.
 * 서버는 result를 페이즈보다 먼저 보내므로(room/match.ts enterPhase) final이 된 순간의 result가 최종 순위다
 */
function usePhaseSounds(view: RoomView, me: string | null) {
  const prev = useRef(view.phase);
  useEffect(() => {
    const before = prev.current;
    prev.current = view.phase;
    if (before === view.phase) return;
    if (view.phase === "playing") playSound("go");
    else if (view.phase === "roundResult") playSound("roundEnd");
    else if (view.phase === "final" && view.players.length > 1) {
      const mine = useRoomStore.getState().result?.ranking.find((r) => r.playerId === me);
      if (mine?.rank === 1) playSound("win");
    }
  }, [view.phase, view.players.length, me]);
}

function BigNumber({ seconds }: { seconds: number }) {
  // 숫자가 바뀔 때마다 한 번 (설명 화면 5·4·3·2·1, 실시간 게임 준비 3·2·1)
  useEffect(() => playSound("tick"), [seconds]);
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

/**
 * 게임 이름·소개·조작법과 인원. 소개는 소개 페이지의 summary를 같이 쓴다 (M6-16).
 * 그 난이도에만 붙는 안내(게임 i18n `note.<난이도>`)는 소개 아래 빨간 글씨로 (M10-26).
 * 두 문장 소개·키보드/터치 조작법은 문구 안의 \n에서 줄을 바꾼다 (M5-58)
 */
function Intro({ view }: { view: RoomView }) {
  const t = useTranslations("match");
  const about = useTranslations("gameAbout");
  const lang = useLocale() as Locale;
  const round = useRoomStore((s) => s.round);
  const intro = round ? gameIntro(round.gameId, lang, round.difficulty) : null;
  return (
    <>
      <h2 className="text-2xl font-bold">{round ? gameName(round.gameId, lang) : ""}</h2>
      {round && intro && (
        <div
          className="bg-ground-up border-ink flex flex-col gap-2 rounded-2xl border-[3px] px-4 py-3"
          data-testid="game-intro"
        >
          <p className="font-bold whitespace-pre-line">{about(`${round.gameId}.summary`)}</p>
          {intro.note && (
            <p className="text-coral font-bold whitespace-pre-line" data-testid="game-intro-note">
              {intro.note}
            </p>
          )}
          <p className="text-chalk-dim text-sm whitespace-pre-line">{intro.howTo}</p>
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
