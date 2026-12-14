"use client";

import { games, scenes } from "@hocade/games";
import { gameGroup, hasSharedBoard } from "@hocade/shared";
import type {
  BoardRules,
  GameManifest,
  GameModule,
  GameScene,
  GameSceneContext,
  LaneRules,
  RankEntry,
  RealtimeRules,
  RoomView,
} from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { createGameInput } from "../../lib/input/game";
import { createTouchState } from "../../lib/input/touch";
import {
  createBoardNet,
  createLaneNet,
  createRealtimeNet,
  createStageNet,
  previewSnapshot,
  type LaneNet,
  type RealtimeNet,
  type StageNet,
  type StageSink,
} from "../../lib/netcode";
import type { Locale } from "../../lib/i18n/locale";
import { gameT, touchLabels } from "../../lib/lobby";
import { playBed, playSound } from "../../lib/sound";
import type { RoundInfo } from "../../lib/room-store";
import { useRemainingMs } from "../../lib/useRemaining";
import type { AppMsg } from "../../lib/ws";
import { GameCanvas } from "../GameCanvas";
import { TouchControls } from "../TouchControls";

// 플레이 화면: 남은 시간 바(React) + 게임 캔버스(Phaser). 캔버스 안은 게임이 그린다 (SPEC Q49).
// 세로 720×1280 기준으로 그리고 Scale.FIT이 기기에 맞춘다 — 웹과 앱이 같은 화면이다.
// 다만 한 무대형(몸끼리 부딪히는 무대 게임)은 가로가 긴 창(데스크톱·가로로 든 폰)에서 가로 1280×720으로 그린다 (SPEC Q57).
// 세로 캔버스를 가로 창에 넣으면 높이에 맞춰 폭이 좁아져 무대가 작게 보이기 때문이다. 씬은 this.scale로 크기를 읽는다.
// 매니페스트 stageAspect가 "3:4"인 게임(땅따먹기)은 세로가 짧은 720×960으로 그린다: 브라우저 주소창이 있는 폰에서
// 9:16은 높이에 맞춰 양옆이 비지만, 3:4는 너비에 맞춰 판이 더 커진다 (ADR-49)

/** 세로 캔버스 (가로 창의 한 무대형 말고 전부) */
const PORTRAIT = { w: 720, h: 1280 };
/** 짧은 세로 캔버스 (manifest.stageAspect "3:4", ADR-49) */
const PORTRAIT_SHORT = { w: 720, h: 960 };
/** 가로 캔버스 (가로 창의 한 무대형) */
const LANDSCAPE = { w: 1280, h: 720 };

/** 이 게임의 세로 캔버스 크기 (데모 페이지도 쓴다) */
export function portraitSize(manifest: GameManifest | undefined): { w: number; h: number } {
  return manifest?.stageAspect === "3:4" ? PORTRAIT_SHORT : PORTRAIT;
}

/**
 * 이 라운드 게임의 씬 코드와 Phaser를 미리 받는다 (SPEC M10-3). MatchScreen이 라운드 정보를 받는 카운트다운 시작에
 * 부른다 — 문제 풀이형은 GameStage가 playing에서야 마운트되므로, 그때 받기 시작하면 제한시간이 흐르는 동안 화면이 비어 있었다
 * (느린 4G에서 약 2.8초). 같은 동적 import는 한 번만 받으므로 GameStage·GameCanvas가 나중에 부르면 바로 끝난다.
 * 실패해도 그대로 둔다: GameStage가 다시 부르며 그때 다시 받는다
 */
export function prefetchStage(gameId: string): void {
  void scenes[gameId as keyof typeof scenes]?.().catch(() => undefined);
  void import("phaser").catch(() => undefined);
}

/**
 * 이 게임을 가로로 그릴지. 한 무대형이고 창이 가로로 길 때. 라운드 중에 캔버스를 다시 만들지 않도록
 * 라운드 시작 때 한 번 정한다 (MatchScreen이 정해 넘긴다)
 */
export function wideStage(gameId: string): boolean {
  // 등록 목록이 아니라 GameManifest로 본다: 지금 등록된 한 무대형 게임이 없어도 한 무대형 분기는 남긴다
  const manifest: GameManifest | undefined = games[gameId as keyof typeof games]?.manifest;
  if (manifest?.kind !== "realtime" || typeof window === "undefined") return false;
  return window.matchMedia("(orientation: landscape)").matches;
}

export function GameStage({
  view,
  round,
  me,
  send,
  serverNow,
  sink,
  wide = false,
  live = true,
  revealing = false,
  ranking = null,
}: {
  view: RoomView;
  round: RoundInfo;
  me: string;
  send: (msg: AppMsg) => boolean;
  serverNow: () => number;
  /** 실시간형 스냅샷·판형 공유 판을 받을 자리 (RoomSession). 라운드 동안만 꽂는다 (M4-5, M5-85) */
  sink: StageSink;
  /** 가로 캔버스로 그린다 (wideStage) */
  wide?: boolean;
  /**
   * playing이면 true. 실시간 게임은 카운트다운 동안 false로 먼저 띄워 시작 상태를 보여 주고 움직이지 않는다 (SPEC M5-35)
   */
  live?: boolean;
  /** 라운드 결과 앞 공개 중 (manifest.revealSec, SPEC M5-62). 남은 시간 바와 터치 버튼을 숨긴다 */
  revealing?: boolean;
  /** 이번 라운드 순위 (라운드 결과 페이즈에서만). 씬의 ctx.reveal 구독자에게 넘긴다 */
  ranking?: readonly RankEntry[] | null;
}) {
  const t = useTranslations("match");
  const lang = useLocale() as Locale;
  // 넓은 타입으로 받는다: 아직 등록된 게임이 없는 형태(lane)도 분기에서 좁힐 수 있게
  const game = games[round.gameId as keyof typeof games] as GameModule | undefined;
  const size = wide ? LANDSCAPE : portraitSize(game?.manifest);
  const short = !wide && size.h === PORTRAIT_SHORT.h;
  const [scene, setScene] = useState<GameScene | null>(null);
  const [ctx, setCtx] = useState<GameSceneContext | null>(null);
  const touch = useMemo(createTouchState, []);
  // 라운드 중에 바뀌어도 씬을 다시 만들지 않아야 하는 것들
  const latest = useRef({ send, players: view.players, serverNow });
  latest.current = { send, players: view.players, serverNow };

  useEffect(() => {
    let alive = true;
    const load = scenes[round.gameId as keyof typeof scenes];
    if (!load) return;
    void load().then((m) => {
      if (alive) setScene(m.scene);
    });
    return () => {
      alive = false;
    };
  }, [round.gameId]);

  // 공개 시간(SPEC M5-62): 씬은 처음 받은 ctx를 끝까지 쓰므로 순위는 구독으로 넘긴다.
  // 순위는 React state가 아니라 ref로 들고, 구독하는 순간 이미 와 있으면 바로 넘긴다 (재접속하면 씬이 늦게 뜬다)
  const revealRanking = useRef<readonly RankEntry[] | null>(null);
  const revealSubs = useRef(new Set<(ranking: readonly RankEntry[]) => void>());
  useEffect(() => {
    revealRanking.current = ranking;
    if (ranking) for (const cb of revealSubs.current) cb(ranking);
  }, [ranking]);

  // 실시간 게임은 카운트다운부터 씬을 띄운다 (SPEC M5-35). 씬은 처음 받은 ctx를 끝까지 쓰므로 net을 바꿔 끼울 자리를 둔다
  const stageNet = useRef<StageNet | null>(null);

  // 라운드마다 한 번. 키보드 리스너를 여기서 달고 cleanup에서 뗀다 (렌더마다 쌓이면 안 된다)
  useEffect(() => {
    if (!game) return;
    // 키보드 + 터치 + 달리기(2연타)를 한 번에 묶는다. 데모 페이지와 같은 경로다
    const input = createGameInput(game.manifest.input.actions, touch);
    // 실시간형: 카운트다운 동안은 시작 상태만 보여 주고 입력은 버린다. playing이 되면 아래 효과가 진짜 연결을 잇는다
    const stage = gameGroup(game.manifest) === "live" ? createStageNet() : null;
    stageNet.current = stage;
    stage?.show(previewSnapshot(game, round.seed, round.difficulty, latest.current.players));
    const sceneEvents = new Map<string, unknown>();
    window.__hocade = { ...window.__hocade, sceneEvent: (type) => sceneEvents.get(type) };
    const players = latest.current.players;
    // 경기 시작 인원 (SPEC Q19). 이전 서버는 round에 싣지 않아 지금 인원으로 대신한다
    const playerCount = round.players ?? Math.max(1, players.length);
    const playStart = round.endsAt - game.manifest.durationSec * 1000;
    // 판형 공유 판 (SPEC M5-85): 카운트다운부터 연결을 만들어 둔다. 재접속하면 서버가 round 바로 뒤에 지금 판을 보낸다
    const boardRules = game.manifest.kind === "board" ? (game.rules as BoardRules) : null;
    const board =
      boardRules && hasSharedBoard(boardRules)
        ? createBoardNet({
            rules: boardRules,
            me: { id: me, index: players.find((p) => p.id === me)?.index ?? 0 },
            round: round.round,
            seed: round.seed,
            difficulty: round.difficulty,
            playerCount,
            send: (msg) => latest.current.send(msg),
            nowMs: () => latest.current.serverNow() - playStart,
          })
        : null;
    const unlisten = board
      ? sink.listen((msg) => {
          if (msg.t === "board") board.receive(msg);
        })
      : null;
    if (board) window.__hocade = { ...window.__hocade, lastBoard: () => board.peek() };
    setCtx({
      me,
      players: players.map((p) => ({
        id: p.id,
        index: p.index,
        nickname: p.nickname,
      })),
      playerCount,
      difficulty: round.difficulty,
      seed: round.seed,
      // 플레이 시작(서버 endsAt − 제한시간)을 이 브라우저의 performance.now 기준으로 바꾼다.
      // 씬이 늦게 떠도 모두 같은 순간부터 잰다 (10초세기, 시간 동기화 오프셋은 serverNow가 반영)
      startedAt: performance.now() - (latest.current.serverNow() - playStart),
      input: { read: () => input.read() },
      hud: {
        // 손가락이 주 입력인 기기 → 터치 버튼에 쿨타임 표시, 아니면 씬이 직접 그린다
        touch: window.matchMedia("(pointer: coarse)").matches,
        setCooldown: (action, remaining) => {
          touch.cooldown[action] = remaining;
        },
      },
      net: stage
        ? stage.net
        : board
          ? board.net
          : {
              /**
               * 문제 풀이형: 씬이 보낸 {q, a}를 answer 메시지로 올린다. 서버가 같은 시드로 같은 문제를
               * 만들어 채점한다 (ARCHITECTURE §7)
               */
              send: (payload) => {
                const m = payload as { q?: unknown; a?: unknown };
                if (typeof m?.q !== "number") return;
                latest.current.send({ t: "answer", round: round.round, q: m.q, a: m.a });
              },
              /** 문제 풀이형은 서버가 스냅샷을 보내지 않는다 */
              onSnapshot: () => () => {},
            },
      // 씬 알림은 화면에 쓰지 않는다. 마지막 값만 E2E 디버그 훅(sceneEvent)에 남긴다 (눈치 숫자 공개 진행, M5-63)
      events: { emit: (type, payload) => sceneEvents.set(type, payload) },
      // 정답·오답 소리 (SPEC M10-5)와 배경 소리 (M10-21). 꺼져 있으면 아무것도 하지 않는다
      sound: { play: playSound, bed: playBed },
      // 게임 문구 (씬이 그리는 이름표·안내 등). 키 그대로 내보내면 키 이름이 보인다
      t: gameT(round.gameId, lang),
      // 공개 시간이 있는 게임만 (SPEC M5-62)
      ...(game.manifest.revealSec !== undefined
        ? {
            reveal: {
              onRanking: (cb: (ranking: readonly RankEntry[]) => void) => {
                const subs = revealSubs.current;
                subs.add(cb);
                if (revealRanking.current) cb(revealRanking.current);
                return () => subs.delete(cb);
              },
            },
          }
        : {}),
    });
    return () => {
      input.dispose();
      stage?.detach();
      stageNet.current = null;
      unlisten?.();
      board?.dispose();
      setCtx(null);
      window.__hocade = { ...window.__hocade, sceneEvent: undefined, lastBoard: undefined };
    };
  }, [
    game,
    me,
    round.round,
    round.seed,
    round.difficulty,
    round.endsAt,
    round.players,
    touch,
    lang,
    sink,
  ]);

  // playing에서만: 서버 스냅샷 ↔ 입력을 잇는다. snap은 React state를 거치지 않고 여기로 바로 온다 (M4-5).
  // 카운트다운에 만들면 서버가 쓰지 않는 입력이 브라우저 예측에만 쌓인다
  useEffect(() => {
    const stage = stageNet.current;
    if (!live || !game || !stage) return;
    let realtime: RealtimeNet | LaneNet | null = null;
    if (game.manifest.kind === "realtime") {
      realtime = createRealtimeNet({
        rules: game.rules as RealtimeRules,
        manifest: game.manifest,
        me,
        send: (msg) => latest.current.send(msg),
      });
    } else if (game.manifest.kind === "lane") {
      realtime = createLaneNet({
        rules: game.rules as LaneRules,
        manifest: game.manifest,
        me,
        seed: round.seed,
        difficulty: round.difficulty,
        send: (msg) => latest.current.send(msg),
      });
    }
    if (!realtime) return;
    const net = realtime;
    const unlisten = sink.listen((msg) => {
      if (msg.t === "snap") net.receive(msg);
    });
    // E2E가 들여다보는 디버그 훅 (app/dev/*와 같은 방식)
    window.__hocade = { ...window.__hocade, lastSnap: () => net.lastSnapshot() };
    stage.attach(net.net);
    return () => {
      stage.detach();
      net.dispose();
      unlisten();
      window.__hocade = { ...window.__hocade, lastSnap: undefined };
    };
    // ctx(stageNet)를 만든 효과와 같은 라운드 값에 묶는다
  }, [live, game, me, round.round, round.seed, round.difficulty, round.endsAt, touch, lang, sink]);

  if (!game) {
    return <Notice>{t("sceneFailed")}</Notice>;
  }
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {/* 공개 중에는 플레이 시간이 이미 끝났으므로 남은 시간 바를 숨긴다 (SPEC M5-62).
          남은 시간을 게임이 따로 보여 주면 막대를 그리지 않는다 (manifest.hideTimer, SPEC M5-106) */}
      {!revealing && game.manifest.hideTimer !== true && (
        <TimerBar
          // 모두 끝나 서버가 마감을 당기면(allDoneEndSec, SPEC M5-69) 페이즈 마감(view.endsAt)이 더 이르다.
          // round.endsAt(원래 종료 시각)은 씬의 시작 시각 기준이라 그대로 두고 막대만 이른 쪽을 따른다
          endsAt={
            view.phase === "playing" && view.endsAt !== null
              ? Math.min(round.endsAt, view.endsAt)
              : round.endsAt
          }
          total={game.manifest.durationSec * 1000}
          now={serverNow}
          hideSeconds={game.manifest.hideTimerSeconds === true}
        />
      )}
      {/* 남는 세로 공간에 맞춘다: 너비를 기준으로 하면 세로 캔버스가 화면 아래로 넘쳐 숫자패드가 잘린다 */}
      {/* 3:4 틀은 너비가 먼저 차는 폰이 주 대상이라 남는 공간(컨테이너 단위)의 너비·높이 중 작은 쪽에 맞춰 3:4를 지킨다 (ADR-49) */}
      <div
        className={`flex min-h-0 flex-1 items-center justify-center ${short ? "[container-type:size]" : ""}`}
      >
        {/* 가로 캔버스는 남는 공간을 다 쓰고 Scale.FIT이 16:9로 맞춘다 */}
        <div
          className={
            wide
              ? "relative h-full w-full"
              : short
                ? "relative aspect-[3/4] w-[min(100cqw,75cqh)]"
                : "relative aspect-[9/16] h-full max-w-full"
          }
          data-stage={wide ? "landscape" : short ? "portrait-short" : "portrait"}
        >
          {scene && ctx && (
            <GameCanvas
              key={`${ctx.seed}-${ctx.difficulty}-${size.w}x${size.h}`}
              width={size.w}
              height={size.h}
              className="h-full w-full overflow-hidden rounded-2xl"
              scenes={() => [scene.create(ctx)]}
            />
          )}
        </div>
      </div>
      {!revealing && (
        <TouchControls
          actions={game.manifest.input.actions}
          buttons={game.manifest.input.touchButtons !== false}
          center={game.manifest.input.touchButton === "center"}
          stage={game.manifest.stage}
          state={touch}
          labels={touchLabels(game.manifest.id, lang)}
        />
      )}
    </div>
  );
}

/**
 * 남은 시간. 서버 endsAt 기준이라 모든 화면이 같은 값을 본다.
 * hideSeconds면 게이지만 남긴다 (manifest.hideTimerSeconds — 10초세기)
 */
function TimerBar({
  endsAt,
  total,
  now,
  hideSeconds,
}: {
  endsAt: number;
  total: number;
  now: () => number;
  hideSeconds: boolean;
}) {
  // 카운트다운 동안은 endsAt까지 제한시간보다 길게 남아 있다: 가득 찬 채로 둔다
  const ms = Math.min(total, useRemainingMs(endsAt, now));
  const percent = total > 0 ? Math.min(100, (ms / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2" data-testid="timer">
      <div className="bg-ground-up border-ink h-3 flex-1 overflow-hidden rounded-full border-2">
        <div className="bg-gold h-full" style={{ width: `${percent}%` }} />
      </div>
      {!hideSeconds && (
        <span className="w-8 text-right text-lg font-bold tabular-nums" data-seconds>
          {Math.ceil(ms / 1000)}
        </span>
      )}
    </div>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center px-6 text-center" data-testid="notice">
      <p className="text-chalk-dim">{children}</p>
    </div>
  );
}
