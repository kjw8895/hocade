"use client";

import { games, scenes, texts } from "@hocade/games";
import { dailyRules, type DailyGameId } from "@hocade/games/daily";
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  DailyRequestError,
  fetchDaily,
  finishDaily,
  formatCountdown,
  formatDailyTime,
  startDaily,
  type DailyBoard,
  type DailyError,
  type DailyInfo,
  type DailyMine,
  type DailyRankRow,
} from "../../lib/daily";
import { ensureGuest } from "../../lib/guest";
import type { Locale } from "../../lib/i18n/locale";
import { createKeyboardInput } from "../../lib/input/keyboard";
import { gameIntro, gameT } from "../../lib/lobby";
import { createLocalBoardLoop } from "../../lib/localBoardLoop";
import { GameCanvas } from "../GameCanvas";
import { NicknameForm } from "../room/NicknameForm";
import { portraitSize } from "../room/GameStage";
import { Button } from "../ui/Button";

// 오늘의 도전 화면 (SPEC M10-9): 시작 안내 → 플레이 → 결과(시안 A: 내 기록 + 1~3위).
// 그날 첫 시작은 기록 판이고, 서버가 이미 시작한 적이 있다고 하면 연습 판이다. 연습은 서버에 보내지 않는다.
// 플레이는 혼자 플레이 루프(lib/localBoardLoop)가 돌리고, 기록 판은 완주하면 받은 수 목록을 서버에 보내
// 서버가 다시 둬서 확인하고 서버 시각으로 시간을 잰다

const ME = "p0";

type Mode = "ranked" | "practice";

type Phase =
  | { k: "intro" }
  | { k: "starting" }
  | { k: "practiceIntro"; mine: DailyMine | null }
  | { k: "playing"; mode: Mode; runToken?: string; round: number }
  | { k: "submitting" }
  | { k: "solved"; mine: DailyMine }
  | { k: "timeOver" }
  | { k: "practiceDone"; timeMs: number | null }
  | { k: "failed"; reason: DailyError };

/** children: 빌드 때 그려지는 소개 글·푸터 (page.tsx). 플레이 화면에서는 숨긴다 */
export function DailyPlay({ children }: { children?: React.ReactNode }) {
  const t = useTranslations("daily");
  const [board, setBoard] = useState<DailyBoard | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: "intro" });
  const [error, setError] = useState<DailyError | null>(null);
  const nickname = useRef("");
  const round = useRef(0);

  const reload = () =>
    fetchDaily()
      .then(setBoard)
      .catch(() => setLoadFailed(true));

  useEffect(() => {
    void reload();
  }, []);

  async function start(nick: string) {
    nickname.current = nick;
    setError(null);
    setPhase({ k: "starting" });
    try {
      const guest = await ensureGuest();
      const res = await startDaily(guest.token, nick);
      // 서버가 정한 오늘 도전이 기준이다 (자정을 넘겨 화면을 오래 열어 둔 경우)
      setBoard((b) => ({ challenge: res.challenge, top: b?.top ?? [] }));
      if (res.mode === "ranked") {
        setPhase({ k: "playing", mode: "ranked", runToken: res.runToken, round: ++round.current });
      } else {
        setPhase({ k: "practiceIntro", mine: res.mine });
      }
    } catch (err) {
      setError(err instanceof DailyRequestError ? err.reason : "unknown");
      setPhase({ k: "intro" });
    }
  }

  async function ended(
    mode: Mode,
    runToken: string | undefined,
    timeMs: number | null,
    moves: unknown[],
  ) {
    if (mode === "practice") {
      setPhase({ k: "practiceDone", timeMs });
      return;
    }
    if (timeMs === null || !runToken) {
      setPhase({ k: "timeOver" });
      void reload();
      return;
    }
    setPhase({ k: "submitting" });
    try {
      const { mine } = await finishDaily(runToken, moves);
      await reload();
      setPhase({ k: "solved", mine });
    } catch (err) {
      const reason = err instanceof DailyRequestError ? err.reason : "unknown";
      if (reason === "time_over") setPhase({ k: "timeOver" });
      else setPhase({ k: "failed", reason });
      void reload();
    }
  }

  const practice = () => setPhase({ k: "playing", mode: "practice", round: ++round.current });

  let panel: React.ReactNode = null;
  if (loadFailed) {
    panel = <p className="text-chalk-dim py-10 text-center">{t("loadFailed")}</p>;
  } else if (board) {
    const { challenge, top } = board;

    // 플레이 화면은 화면을 꽉 채우므로(h-dvh) 소개 글·푸터(children)를 같이 그리지 않는다
    if (phase.k === "playing") {
      return (
        <DailyStage
          key={phase.round}
          challenge={challenge}
          mode={phase.mode}
          nickname={nickname.current}
          onEnd={(timeMs, moves) => void ended(phase.mode, phase.runToken, timeMs, moves)}
        />
      );
    }

    panel = (
      <div className="mx-auto flex w-full max-w-sm flex-col gap-4 px-6 py-6 text-center">
        {phase.k === "intro" || phase.k === "starting" ? (
          <Intro challenge={challenge} error={error}>
            {phase.k === "starting" ? (
              <p className="text-chalk-dim py-3">{t("starting")}</p>
            ) : (
              <StartForm onSubmit={(nick) => void start(nick)} />
            )}
          </Intro>
        ) : phase.k === "practiceIntro" ? (
          <PracticeIntro challenge={challenge} mine={phase.mine} onPractice={practice} />
        ) : phase.k === "submitting" ? (
          <p className="text-chalk-dim py-10" data-testid="daily-submitting">
            {t("submitting")}
          </p>
        ) : (
          <Result phase={phase} top={top} nickname={nickname.current} onPractice={practice} />
        )}
      </div>
    );
  }

  // children(소개 글·푸터)은 오늘 도전을 받기 전에도 그린다. 그래야 빌드 HTML에 들어간다 (M10-51)
  return (
    <>
      {panel}
      {children}
    </>
  );
}

function GameTitle({ challenge }: { challenge: DailyInfo }) {
  const tDifficulty = useTranslations("difficulty");
  const lang = useLocale() as Locale;
  return (
    <h1 className="text-xl font-bold">
      {texts[challenge.gameId][lang].name}{" "}
      <span className="bg-coral text-ink border-ink rounded-md border-2 px-1.5 align-[3px] text-xs font-bold">
        {tDifficulty(challenge.difficulty)}
      </span>
    </h1>
  );
}

function Intro({
  challenge,
  error,
  children,
}: {
  challenge: DailyInfo;
  error: DailyError | null;
  children: React.ReactNode;
}) {
  const t = useTranslations("daily");
  const lang = useLocale() as Locale;
  // 그 난이도에만 붙는 게임 안내 (게임 i18n note.<난이도>, 예: 한붓그리기 매우 어려움의 끝 칸)
  const note = gameIntro(challenge.gameId, lang, challenge.difficulty)?.note;
  return (
    <section className="flex flex-col gap-4" data-testid="daily-intro">
      <p className="text-chalk-faint text-sm">
        {t("title")} · {challenge.date}
      </p>
      <GameTitle challenge={challenge} />
      <div className="bg-ground-deep border-ink rounded-xl border-2 px-3 py-2.5 text-left text-sm leading-relaxed">
        {note && (
          <p className="text-coral font-bold whitespace-pre-line" data-testid="daily-intro-note">
            {note}
          </p>
        )}
        <p className="whitespace-pre-line">{texts[challenge.gameId][lang].howTo}</p>
        <p className="mt-2">{t("rulesLimit", { min: challenge.durationSec / 60 })}</p>
        <p className="text-gold font-bold">{t("rulesFirst")}</p>
      </div>
      {error && (
        <p className="text-coral text-sm" role="alert">
          {error === "bad_nickname" ? null : t(`error.${error}`)}
        </p>
      )}
      {children}
    </section>
  );
}

/** 닉네임 입력 + 기록 도전 시작. 닉네임 확인·저장은 방 입장과 같은 NicknameForm */
function StartForm({ onSubmit }: { onSubmit: (nickname: string) => void }) {
  const t = useTranslations("daily");
  return (
    <div data-testid="daily-start">
      <NicknameForm onSubmit={onSubmit} label={t("nicknameLabel")} submitLabel={t("startRanked")} />
    </div>
  );
}

function PracticeIntro({
  challenge,
  mine,
  onPractice,
}: {
  challenge: DailyInfo;
  mine: DailyMine | null;
  onPractice: () => void;
}) {
  const t = useTranslations("daily");
  return (
    <section className="flex flex-col gap-4" data-testid="daily-practice-intro">
      <span className="bg-coral text-ink border-ink self-center rounded-lg border-2 px-2 py-0.5 text-sm font-bold">
        {t("practiceBadge")}
      </span>
      <GameTitle challenge={challenge} />
      <p className="bg-ground-deep border-ink rounded-xl border-2 px-3 py-2.5 text-sm">
        {t("practiceNote")}
      </p>
      <p
        className="flex items-center justify-between rounded-xl px-1 font-bold"
        data-testid="daily-mine"
      >
        <span>{t("myRecord")}</span>
        <span className="tabular-nums">
          {mine?.timeMs != null ? formatDailyTime(mine.timeMs) : t("noRecord")}
          {mine?.rank != null && (
            <span className="text-chalk-dim ml-2 font-normal">
              {t("standing", { rank: mine.rank })}
            </span>
          )}
        </span>
      </p>
      <Button tone="plain" block onClick={onPractice} data-testid="daily-practice">
        {t("practice")}
      </Button>
      <NextIn nextAt={challenge.nextAt} />
    </section>
  );
}

function NextIn({ nextAt }: { nextAt: number }) {
  const t = useTranslations("daily");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  return (
    <p className="text-chalk-faint text-xs tabular-nums">
      {t("nextIn", { time: formatCountdown(nextAt - now) })}
    </p>
  );
}

/** 결과 (시안 A): 큰 시간 → 순위·완주 인원 → 1~3위(내 줄 강조, 3위 밖이면 4번째 줄에 나) → 연습하기·나가기(홈으로) */
function Result({
  phase,
  top,
  nickname,
  onPractice,
}: {
  phase: Extract<Phase, { k: "solved" | "timeOver" | "practiceDone" | "failed" }>;
  top: DailyRankRow[];
  nickname: string;
  onPractice: () => void;
}) {
  const t = useTranslations("daily");
  const lang = useLocale();
  const mine = phase.k === "solved" ? phase.mine : null;
  const myRank = mine?.rank ?? null;
  const inTop = myRank !== null && myRank <= top.length && top[myRank - 1]?.nickname === nickname;

  const head =
    phase.k === "solved"
      ? { label: t("solved"), time: formatDailyTime(mine!.timeMs!), dim: false }
      : phase.k === "practiceDone" && phase.timeMs !== null
        ? { label: t("solved"), time: formatDailyTime(phase.timeMs), dim: false }
        : phase.k === "failed"
          ? { label: t(`error.${phase.reason}`), time: null, dim: true }
          : { label: t("timeOver"), time: formatDailyTime(600_000), dim: true };

  return (
    <section className="flex flex-col gap-4" data-testid="daily-result" data-outcome={phase.k}>
      {phase.k === "practiceDone" && (
        <span className="bg-coral text-ink border-ink self-center rounded-lg border-2 px-2 py-0.5 text-sm font-bold">
          {t("practiceBadge")}
        </span>
      )}
      <p className="text-chalk-dim text-sm font-bold">{head.label}</p>
      {head.time && (
        <p
          className={`text-5xl leading-none font-black tabular-nums drop-shadow-[0_3px_0_var(--color-ink)] ${head.dim ? "text-chalk-dim" : "text-gold"}`}
          data-testid="daily-time"
        >
          {head.time}
        </p>
      )}
      <p className="font-bold" data-testid="daily-standing">
        {mine && myRank !== null ? (
          <>
            <span className="text-gold">{t("standing", { rank: myRank })}</span>{" "}
            <span className="text-chalk-dim font-normal">
              / {t("finishers", { count: mine.finishers })}
            </span>
          </>
        ) : phase.k === "practiceDone" ? (
          <span className="text-chalk-dim font-normal">{t("practiceDone")}</span>
        ) : (
          <span className="text-chalk-dim font-normal">{t("noRecordToday")}</span>
        )}
      </p>

      <ol className="flex flex-col gap-1.5 text-left" data-testid="daily-ranking">
        {top.map((row, i) => (
          <RankRow
            key={i}
            rank={i + 1}
            row={row}
            me={inTop && myRank === i + 1}
            meLabel={t("me")}
          />
        ))}
        {mine && myRank !== null && !inTop && (
          <RankRow rank={myRank} row={{ nickname, timeMs: mine.timeMs! }} me meLabel={t("me")} />
        )}
      </ol>

      <div className="flex gap-2">
        <Button tone="plain" className="flex-1" onClick={onPractice} data-testid="daily-practice">
          {t("practice")}
        </Button>
        <Link
          href={`/${lang}`}
          className="bg-gold text-ink flex min-h-11 flex-1 items-center justify-center rounded-3xl px-4 py-2.5 font-bold shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.6),inset_0_-4px_0_var(--color-gold-deep)]"
        >
          {t("leave")}
        </Link>
      </div>
    </section>
  );
}

const MEDAL = ["bg-gold", "bg-silver", "bg-bronze"];

function RankRow({
  rank,
  row,
  me,
  meLabel,
}: {
  rank: number;
  row: DailyRankRow;
  me: boolean;
  meLabel: string;
}) {
  return (
    <li
      className={`grid grid-cols-[1.75rem_1fr_auto] items-center gap-2 rounded-xl border-2 px-2.5 py-1.5 text-sm ${me ? "border-gold bg-[#3b3424]" : "border-ink bg-ground-deep"}`}
      data-rank={rank}
      data-me={me || undefined}
    >
      <span
        className={`border-ink flex size-6 items-center justify-center rounded-full border-2 text-xs font-black ${MEDAL[rank - 1] ? `${MEDAL[rank - 1]} text-ink` : "bg-ground-up text-chalk"}`}
      >
        {rank}
      </span>
      <span className="min-w-0 truncate font-bold">
        {row.nickname} {me && <span className="text-chalk-dim font-normal">{meLabel}</span>}
      </span>
      <span className="font-bold tabular-nums">{formatDailyTime(row.timeMs)}</span>
    </li>
  );
}

/**
 * 플레이 화면: 남은 시간 바 + 게임 캔버스. 혼자 플레이 루프로 돌리고, 끝나면 내 시간(못 풀었으면 null)과
 * 받은 수 목록을 넘긴다. 시간은 화면 표시·연습용이고 기록 판의 기록은 서버가 잰다
 */
function DailyStage({
  challenge,
  mode,
  nickname,
  onEnd,
}: {
  challenge: DailyInfo;
  mode: Mode;
  nickname: string;
  onEnd: (timeMs: number | null, moves: unknown[]) => void;
}) {
  const t = useTranslations("daily");
  const lang = useLocale() as Locale;
  const gameId: DailyGameId = challenge.gameId;
  const manifest = games[gameId].manifest;
  const size = portraitSize(manifest);
  const [scene, setScene] = useState<GameScene | null>(null);
  const [ctx, setCtx] = useState<GameSceneContext | null>(null);
  const [left, setLeft] = useState(challenge.durationSec * 1000);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    void scenes[gameId]().then((m) => setScene(m.scene));
  }, [gameId]);

  useEffect(() => {
    const keyboard = createKeyboardInput(manifest.input.actions);
    const loop = createLocalBoardLoop({
      manifest,
      rules: dailyRules(gameId),
      difficulty: challenge.difficulty,
      seed: challenge.seed,
      me: ME,
      durationSec: challenge.durationSec,
      endOnDone: true,
      onEnd: (ranking) => {
        const entry = ranking.find((r) => r.playerId === ME);
        const solved = entry !== undefined && !entry.eliminated;
        onEndRef.current(solved ? entry.value : null, loop.moves());
      },
    });
    loop.start();
    setCtx({
      me: ME,
      players: [{ id: ME, index: 0, nickname }],
      difficulty: challenge.difficulty,
      seed: challenge.seed,
      startedAt: performance.now(),
      // 씬이 입력을 막는 시각도 루프와 같은 10분으로 (manifest.durationSec은 일반 경기 시간)
      durationSec: challenge.durationSec,
      input: { read: () => keyboard.read() },
      net: loop.net,
      events: { emit: () => {} },
      t: gameT(gameId, lang),
    });
    // E2E: 진행 상황과 수 넣기 (판은 테스트가 같은 시드로 계산한다)
    window.__hocade = {
      ...window.__hocade,
      daily: () => ({ ...loop.peek(), mode, moves: loop.moves() }),
      dailyMove: (a: unknown) => loop.net.send({ q: loop.peek().q, a }),
    };
    const tick = setInterval(() => {
      const endsAt = loop.peek().endsAt;
      if (endsAt !== null) setLeft(Math.max(0, endsAt - Date.now()));
    }, 200);
    return () => {
      clearInterval(tick);
      loop.stop();
      keyboard.dispose();
    };
    // 한 판에 한 번만 만든다 (다시 하기는 key로 새로 마운트)
  }, []);

  const total = challenge.durationSec * 1000;
  const sec = Math.ceil(left / 1000);
  return (
    <div
      className="flex h-dvh flex-col gap-2 px-3 pt-3 pb-2"
      data-testid="daily-stage"
      data-mode={mode}
    >
      <div className="flex items-center gap-2">
        {mode === "practice" && (
          <span className="bg-coral text-ink border-ink rounded-md border-2 px-1.5 text-xs font-bold">
            {t("practiceBadge")}
          </span>
        )}
        <div className="bg-ground-up border-ink h-3 flex-1 overflow-hidden rounded-full border-2">
          <div className="bg-gold h-full" style={{ width: `${(left / total) * 100}%` }} />
        </div>
        <span
          className="shrink-0 text-right text-lg font-bold whitespace-nowrap tabular-nums"
          data-testid="timer"
        >
          {Math.floor(sec / 60)}:{String(sec % 60).padStart(2, "0")}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <div
          className="relative max-h-full max-w-full"
          style={{ aspectRatio: `${size.w} / ${size.h}`, height: "100%" }}
        >
          {scene && ctx && (
            <GameCanvas
              width={size.w}
              height={size.h}
              className="h-full w-full overflow-hidden rounded"
              scenes={() => [scene.create(ctx)]}
            />
          )}
        </div>
      </div>
    </div>
  );
}
