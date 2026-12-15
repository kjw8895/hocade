// 경기 진행: 상태 머신 countdown → playing → roundResult → (다음 라운드 countdown | final) → lobby,
// endsAt 기반 예약, 라운드 형태별 runner 선택 (ARCHITECTURE §6.1, §6.2)
import {
  RoomPhaseSchema,
  blockedRounds,
  createRng,
  difficultyFor,
  finalRanking,
  pickRoundGame,
  RANDOM_GAME,
  gameGroup,
  STAGE_READY_MS,
  roundResultMs,
  roundScores,
  type ClientMsg,
  type GameKind,
  type GameModule,
  type GameRegistry,
  type RankEntry,
} from "@hocade/shared";
import { games } from "@hocade/games";
import { z } from "zod";
import { UNKNOWN_CLIENT } from "../device";
import { coloKinds } from "../metrics";
import type { EventHandler, Player, RoomContext } from "./context";
import { boardRound } from "./boardRound";
import { laneRound } from "./laneRound";
import { admitWaiting } from "./lobby";
import { parallelRound } from "./parallelRound";
import { realtimeRound } from "./realtimeRound";

/**
 * 라운드 시작 전 **게임 설명** 시간. 웹이 이름·목표·조작법을 보여 주고, 마지막 COUNT_FROM_MS(5초)부터
 * 큰 숫자를 센다 (SPEC Q43, M5-42에서 5초 → 10초)
 */
export const COUNTDOWN_MS = 10_000;
/**
 * 실시간형 게임(한 무대형·각자 진행형)은 설명이 끝나면 **따로** 게임 화면을 띄우고 3·2·1을 더 센다
 * (STAGE_READY_MS, SPEC M5-37·M5-42 사용자 결정: 설명 10초 + 준비 3초). 다같이 준비할 시간이다
 */
const countdownMs = (game: GameModule) =>
  COUNTDOWN_MS + (gameGroup(game.manifest) === "live" ? STAGE_READY_MS : 0);
/** 최종 결과에서 방장이 다시하기를 누르지 않으면 이 시간 뒤 로비로 돌아간다 (SPEC Q43) */
export const FINAL_MS = 30_000;

/** 경기 중 라운드 runner로 가는 메시지 */
export type MatchMsg = Extract<ClientMsg, { t: "answer" | "input" }>;
/** 경기 시작(로비)·다시하기(최종 결과). 방장만 */
export type ControlMsg = Extract<ClientMsg, { t: "start" | "rematch" }>;

/**
 * 라운드 형태별 실행기. playing에 들어갈 때 start, 끝날 때 end가 불린다. game은 match가 정해 넘긴다.
 * 라운드 상태는 Hibernation·배포 뒤에도 남도록 방 상태에 두고, 시간이 걸리는 일은 ctx.schedule로 예약한다
 */
export interface RoundRunner {
  start(ctx: RoomContext, game: GameModule, seed: number): void | Promise<void>;
  onMessage(
    ctx: RoomContext,
    game: GameModule,
    player: Player,
    msg: MatchMsg,
  ): void | Promise<void>;
  onDisconnect(ctx: RoomContext, player: Player): void | Promise<void>;
  end(ctx: RoomContext, game: GameModule): RankEntry[];
  /**
   * 선택: 경기 중 재접속한 참가자에게 round(와 result) 뒤로 runner가 들고 있는 지금 상태를 보낸다.
   * 판형 공유 판(SPEC M5-85)이 쓴다. 실시간형은 다음 틱 스냅샷이 곧 오므로 두지 않는다
   */
  resend?(ctx: RoomContext, game: GameModule, player: Player): void;
}

/** 게임 형태(문제 풀이형: 문제열형·판형 / 실시간형: 한 무대형·각자 진행형) 분기는 이 한 곳뿐이다. 팀전·턴제가 생기면 runner 파일을 더한다 */
export const runners: Record<GameKind, RoundRunner> = {
  parallel: parallelRound,
  board: boardRound,
  realtime: realtimeRound,
  lane: laneRound,
};

/**
 * 페이즈 마감 예약. 경기에는 늘 하나뿐이라(key 없음) 새로 걸면 이전 것을 바꿔 쓴다.
 * data의 phase·round가 지금 상태와 같을 때만 넘어간다 (늦거나 두 번 온 알람 무시)
 */
const PHASE_EVENT = "phaseEnd";
const PhaseEndSchema = z.object({ phase: RoomPhaseSchema, round: z.number().int() });

/**
 * 전체 레지스트리. **진행 중 라운드의 게임을 찾는 데만 쓴다** — 숨기기 전에 시작된 라운드가 살아야 한다.
 * 고를 수 있는 게임(숨김 제외)은 ctx.games다 (M5-28)
 */
const registered: GameRegistry = games;

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/**
 * 판 ID: 시작 시각(UTC `yyyyMMddHHmmss`) + "-" + 무작위 base64url 6자. 예: `20261202045701-Xk3f9a`.
 * 이용 통계로 한 경기를 묶는다 (SPEC M7-20). 시각이 앞이라 문자열 정렬이 시작 순서이고,
 * 무작위 6자(36비트)는 같은 초에 시작한 판끼리만 겹치지 않으면 된다
 */
export function newMatchId(now = Date.now()): string {
  const time = new Date(now).toISOString().slice(0, 19).replace(/\D/g, "");
  const random = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(6))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .slice(0, 6);
  return `${time}-${random}`;
}

/** 지금 라운드의 게임. 배포로 게임이 빠졌으면 undefined */
function currentGame(ctx: RoomContext): GameModule | undefined {
  const id = ctx.state.match?.gameId;
  return id === undefined ? undefined : registered[id];
}

/**
 * 경기 시작 인원 (SPEC Q19). 라운드 게임을 고르고, round 메시지의 players로 보내 판 크기를 인원으로 정하는 판형 게임
 * (땅따먹기, SPEC M5-85)이 서버와 브라우저에서 같은 판을 만든다. 이 필드가 없던 저장분은 지금 인원으로 대신한다
 */
export function matchPlayerCount(ctx: RoomContext): number {
  return ctx.state.match?.playerCount ?? Math.max(1, ctx.state.players.length);
}

function isSeated(ctx: RoomContext, player: Player): boolean {
  return ctx.state.players.some((p) => p.id === player.playerId);
}

/** start(로비)·rematch(최종 결과)는 방장만. 다른 페이즈에서 온 것은 무시한다 */
export async function control(ctx: RoomContext, player: Player, msg: ControlMsg): Promise<void> {
  const state = ctx.state;
  if (!isSeated(ctx, player)) return;
  if (state.phase !== (msg.t === "start" ? "lobby" : "final")) return;
  if (state.hostId !== player.playerId) {
    return ctx.send(player.playerId, { t: "error", code: "notHost" });
  }
  if (msg.t === "rematch") return backToLobby(ctx);
  // 지정 게임이 지금 인원과 맞지 않거나 무작위 후보(뺀 게임·뒤 라운드 지정 게임 제외)가 없으면 시작하지 않는다
  // (SPEC Q15·Q17·M5-74, 웹은 버튼을 막는다)
  const { rounds, excluded } = state.settings;
  if (blockedRounds(rounds, state.players.length, ctx.games, excluded).length > 0) {
    return ctx.send(player.playerId, { t: "error", code: "badSettings" });
  }
  const startedAt = Date.now();
  const matchId = newMatchId(startedAt);
  ctx.metric({
    event: "match_start",
    players: state.players.length,
    rounds: rounds.length,
    matchId,
    colos: coloKinds(state.players.map((p) => state.clients[p.id]?.colo ?? "")),
  });
  // D1 판 기록 (SPEC M7-21). 무작위에서 뺀 게임은 무작위 라운드가 있을 때만 남긴다
  ctx.matchLog.start({
    matchId,
    roomCode: state.code ?? "",
    startedAt,
    hostRef: state.hostId ?? "",
    roundCount: rounds.length,
    difficulty: state.settings.difficulty,
    players: state.players.map((p) => ({
      ref: p.id,
      nickname: p.nickname,
      client: state.clients[p.id] ?? UNKNOWN_CLIENT,
    })),
    excluded: rounds.includes(RANDOM_GAME) ? excluded : [],
  });
  return nextRound(ctx, matchId);
}

/**
 * 경기 중 재접속한 참가자에게 지금 라운드의 round 메시지를 다시 보낸다 (M3-12).
 * welcome의 RoomView에는 페이즈와 endsAt만 있어(room/lobby.ts toView) 게임·시드를 알 수 없다.
 * 보내는 값은 카운트다운 때 모두에게 보낸 것과 같아야 한다:
 * - endsAt은 플레이 종료 시각이다. countdown이면 state.endsAt(카운트다운 마감) + 제한시간, playing이면 state.endsAt 그대로,
 *   roundResult면 결과 마감 − 결과 길이(roundResultMs) = 결과에 들어간 시각
 * - difficulty는 playing이면 라운드가 쓰는 값(state.parallel·state.board), 그 밖에는 설정에서 다시 구한다
 *   (경기 중 설정은 바뀌지 않으므로 카운트다운 때 보낸 값과 같다)
 * roundResult면 뒤이어 이번 라운드 result도 보낸다. 공개(revealSec) 중이면 게임 화면에서 공개를 이어 보고,
 * 아니면 결과 화면을 바로 본다 (SPEC M5-62). 자리가 없는 대기자(SPEC Q7)와 최종 결과(final)에는 보내지 않는다
 */
export function resendRound(ctx: RoomContext, player: Player): void {
  const state = ctx.state;
  const { phase } = state;
  if (phase !== "countdown" && phase !== "playing" && phase !== "roundResult") return;
  if (!isSeated(ctx, player) || !state.match || state.endsAt === null) return;
  const game = currentGame(ctx);
  if (!game) return;
  // 원래 플레이 종료 시각. 마감을 당겼어도(SPEC M5-69) 처음 보낸 값과 같아야 씬의 시작 시각이 맞는다
  const playEndsAt =
    state.match.playEndsAt ??
    (phase === "countdown"
      ? state.endsAt + game.manifest.durationSec * 1000
      : phase === "playing"
        ? state.endsAt
        : state.endsAt - roundResultMs(game.manifest));
  ctx.send(player.playerId, {
    t: "round",
    round: state.match.round,
    gameId: game.manifest.id,
    gameVersion: game.manifest.version,
    seed: state.match.seed,
    difficulty:
      state.parallel?.difficulty ??
      state.board?.difficulty ??
      difficultyFor(game, state.settings.difficulty),
    endsAt: playEndsAt,
    players: matchPlayerCount(ctx),
  });
  if (phase === "roundResult") {
    const ranking = state.match.ranking;
    ctx.send(player.playerId, { t: "result", ranking, scores: roundScores(ranking) });
  }
  runners[game.manifest.kind].resend?.(ctx, game, player);
}

/**
 * 한 무대형 라운드가 제한시간 전에 끝났다 (마지막 한 명이 남음). 마감 예약(phaseEnd)을 지금으로 당겨
 * 다음 알람에서 평소와 같은 길(enterRoundResult)로 넘어가게 한다 — 상태 머신은 한 곳에만 둔다.
 * 지금 그 라운드가 playing일 때만 당긴다 (늦게 도착한 틱 무시).
 * realtimeRound가 이 함수를 부르고 이 파일이 realtimeRound를 import하므로 순환이지만,
 * 함수 선언이라 모듈 평가 순서와 상관없이 안전하다
 */
export async function finishRoundNow(ctx: RoomContext, round: number): Promise<void> {
  if (ctx.state.phase !== "playing" || ctx.state.match?.round !== round) return;
  await ctx.schedule(Date.now(), { kind: PHASE_EVENT, data: { phase: "playing", round } });
}

/**
 * 참가자가 모두 끝났다: delayMs 뒤에 플레이를 끝낸다 (매니페스트 allDoneEndSec, SPEC M5-69).
 * 새 마감 = min(지금 + delayMs, 지금 마감)이라 제한시간을 넘기지 않고, 마감을 늦추는 일도 없다.
 * 당길 때는 state.endsAt을 바꿔 저장·재예약하고 state patch로 알린다 (화면의 남은 시간 막대가 따라온다).
 * 원래 플레이 종료 시각(match.playEndsAt)은 그대로라 플레이 시작 시각과 재접속 round 메시지는 흔들리지 않는다.
 * delayMs ≤ 0이면 finishRoundNow와 같다 (lane 기본, 미로탈출·인내의 계단)
 */
export async function finishRoundAfter(
  ctx: RoomContext,
  round: number,
  delayMs: number,
): Promise<void> {
  const state = ctx.state;
  if (state.phase !== "playing" || state.match?.round !== round || state.endsAt === null) return;
  if (delayMs <= 0) return finishRoundNow(ctx, round);
  const at = Math.min(state.endsAt, Date.now() + delayMs);
  if (at >= state.endsAt) return;
  state.endsAt = at;
  await enterPhase(ctx);
}

/**
 * 이번 라운드 플레이 시작 시각 (서버 절대 시각). 수의 atMs는 이것을 기준으로 잰다.
 * 마감을 당겨도(SPEC M5-69) 바뀌지 않게 원래 종료 시각(match.playEndsAt)에서 구한다
 */
export function playStartAt(ctx: RoomContext, game: GameModule): number {
  const state = ctx.state;
  return (state.match?.playEndsAt ?? state.endsAt!) - game.manifest.durationSec * 1000;
}

/** answer·input을 playing 중인 라운드의 runner로 넘긴다. 그 밖의 페이즈에서는 무시한다 */
export async function handle(ctx: RoomContext, player: Player, msg: MatchMsg): Promise<void> {
  if (ctx.state.phase !== "playing" || !isSeated(ctx, player)) return;
  const game = currentGame(ctx);
  if (game) await runners[game.manifest.kind].onMessage(ctx, game, player, msg);
}

/**
 * 다음 라운드로 (로비에서 시작할 때는 state.match가 없어 1라운드부터). 라운드 게임은 **경기를 시작할 때의 인원**으로
 * 고른다: 경기 중 인원이 바뀌어도 라운드를 바꾸거나 건너뛰지 않는다 (SPEC Q19, 2026-12-02 사용자 결정. 눈치 숫자도
 * 3명으로 시작했으면 2명이 돼도 그대로 한다). 시작 때 blockedRounds로 모든 라운드를 확인했으므로 늘 게임이 정해진다.
 * 무작위 후보는 뺀 게임·뒤 라운드 지정 게임을 뺀다 (SPEC M5-74, Q14).
 * 배포로 게임이 빠져 고를 게임이 없는 라운드만 건너뛰고, 남은 라운드가 없으면 최종 결과로
 */
async function nextRound(
  ctx: RoomContext,
  matchId = ctx.state.match?.matchId ?? "",
): Promise<void> {
  const state = ctx.state;
  const played = state.match?.played ?? [];
  const playerCount = state.match?.playerCount ?? state.players.length;
  const { rounds, excluded } = state.settings;
  const rng = createRng(newSeed());
  for (let round = (state.match?.round ?? 0) + 1; round <= rounds.length; round++) {
    const id = pickRoundGame(rounds, round - 1, playerCount, played, ctx.games, rng, excluded);
    if (id) return enterCountdown(ctx, round, ctx.games[id]!, playerCount, matchId);
  }
  return enterFinal(ctx);
}

/**
 * 라운드 시작: 시드를 정하고 카운트다운에 들어간다. round 메시지(게임·시드·플레이 종료 시각)를 이때 보내
 * 카운트다운 동안 게임 설명을 보여 줄 수 있게 한다 (SPEC Q44). 메시지는 데이터 먼저, 페이즈 patch 나중
 */
async function enterCountdown(
  ctx: RoomContext,
  round: number,
  game: GameModule,
  playerCount: number,
  matchId: string,
): Promise<void> {
  const state = ctx.state;
  const seed = newSeed();
  const endsAt = Date.now() + countdownMs(game);
  state.phase = "countdown";
  state.endsAt = endsAt;
  state.match = {
    round,
    gameId: game.manifest.id,
    seed,
    played: [...(state.match?.played ?? []), game.manifest.id],
    results: state.match?.results ?? [],
    ranking: [],
    playEndsAt: endsAt + game.manifest.durationSec * 1000,
    playerCount,
    matchId,
  };
  // D1 판 기록 (SPEC M7-21): 실제로 한 게임과 방장이 직접 지정했는지
  ctx.matchLog.round({
    matchId,
    roundNo: round,
    gameId: game.manifest.id,
    gameVersion: game.manifest.version,
    source: state.settings.rounds[round - 1] === RANDOM_GAME ? "random" : "pick",
    difficulty: difficultyFor(game, state.settings.difficulty),
  });
  await enterPhase(ctx, {
    t: "round",
    round,
    gameId: game.manifest.id,
    gameVersion: game.manifest.version,
    seed,
    difficulty: difficultyFor(game, state.settings.difficulty),
    endsAt: endsAt + game.manifest.durationSec * 1000,
    players: playerCount,
  });
}

/**
 * 카운트다운 끝: 플레이 시작. 종료 시각은 round 메시지로 이미 알린 값(카운트다운 마감 + 제한시간)이라
 * 알람이 늦게 와도 바뀌지 않는다. 틱 타이머 같은 runner 일은 여기서부터만 돈다
 */
async function enterPlaying(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  const game = currentGame(ctx);
  if (!game) return enterRoundResult(ctx); // 배포로 게임이 빠진 라운드는 결과 없이 넘긴다
  state.phase = "playing";
  state.endsAt = state.endsAt! + game.manifest.durationSec * 1000;
  await enterPhase(ctx);
  await runners[game.manifest.kind].start(ctx, game, state.match!.seed);
}

/**
 * 플레이 끝: runner가 낸 순위와 이번 라운드 점수(N-1…0점)를 보내고 결과 화면으로. 누적 점수는 최종 결과에서만 (SPEC Q18).
 * 게임에 공개 시간(revealSec)이 있으면 결과 화면 앞에 그만큼 공개가 붙는다 (SPEC M5-62).
 * 순위가 빈 라운드(배포로 게임이 빠짐)는 최종 순위 계산에 넣지 않는다
 */
async function enterRoundResult(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  const game = currentGame(ctx);
  const ranking = game ? runners[game.manifest.kind].end(ctx, game) : [];
  if (ranking.length > 0) state.match!.results.push(ranking);
  state.match!.ranking = ranking;
  state.phase = "roundResult";
  // 이용 통계 (SPEC M7-2). 순위가 빈 라운드(배포로 게임이 빠짐)는 세지 않는다
  if (game && ranking.length > 0) {
    ctx.metric({
      event: "round_end",
      gameId: game.manifest.id,
      difficulty: difficultyFor(game, state.settings.difficulty),
      players: ranking.length,
      round: state.match!.round,
      matchId: state.match!.matchId ?? "",
    });
  }
  ctx.matchLog.roundResult({
    matchId: state.match!.matchId ?? "",
    roundNo: state.match!.round,
    playerCount: ranking.length,
  });
  // 공개 시간이 있는 게임은 그만큼 길다 (공개 + 결과 6초, SPEC M5-62). 마감 예약은 여전히 하나다
  state.endsAt = Date.now() + roundResultMs(game?.manifest);
  await enterPhase(ctx, { t: "result", ranking, scores: roundScores(ranking) });
}

/** 최종 결과. 마감 예약의 round는 마지막으로 한 라운드 번호다 */
async function enterFinal(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  const now = Date.now();
  state.phase = "final";
  state.endsAt = now + FINAL_MS;
  const matchId = state.match!.matchId ?? "";
  ctx.metric({
    event: "match_end",
    players: state.players.length,
    rounds: state.match!.results.length,
    matchId,
  });
  // 총점 → 1위 횟수 → 마지막 라운드 순위로 정한 최종 순위와 총점 (SPEC Q45)
  const final = finalRanking(state.match!.results);
  // D1 판 기록 (SPEC M7-21): 끝까지 남은 사람의 순위·총점. 한 라운드도 순위에 없었으면 null
  ctx.matchLog.finish({
    matchId,
    at: now,
    players: state.players.map((p) => ({
      ref: p.id,
      rank: final.ranking.find((e) => e.playerId === p.id)?.rank ?? null,
      score: final.scores[p.id] ?? null,
    })),
  });
  await enterPhase(ctx, { t: "result", ...final });
}

/**
 * 다시하기 또는 최종 결과 시간 끝: 로비로 돌아간다. 설정은 그대로 둔다.
 * 로비가 된 뒤에 경기 동안 기다리던 사람들을 들여보낸다 (SPEC Q7) — 페이즈가 lobby여야 join이 자리를 준다
 */
async function backToLobby(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  state.phase = "lobby";
  state.endsAt = null;
  state.match = null;
  await ctx.save();
  await ctx.cancel(PHASE_EVENT);
  ctx.broadcast({ t: "state", patch: { phase: "lobby", endsAt: null } });
  await admitWaiting(ctx);
}

/**
 * 바뀐 페이즈를 저장하고 마감을 예약한 뒤, data(있으면)와 페이즈 patch를 보낸다.
 * playing은 게임 lateMs만큼 늦게 끝낸다 (SPEC Q122): 마감 직전에 둔 판형 수가 도착할 시간이다. 화면에 보내는 endsAt은 그대로다
 */
async function enterPhase(
  ctx: RoomContext,
  data?: Parameters<RoomContext["broadcast"]>[0],
): Promise<void> {
  const { phase, endsAt, match } = ctx.state;
  const late = phase === "playing" ? (currentGame(ctx)?.manifest.lateMs ?? 0) : 0;
  await ctx.save();
  await ctx.schedule(endsAt! + late, { kind: PHASE_EVENT, data: { phase, round: match!.round } });
  if (data) ctx.broadcast(data);
  ctx.broadcast({ t: "state", patch: { phase, endsAt } });
}

/** 페이즈 마감 알람. 지금 페이즈·라운드가 예약한 때와 같을 때만 넘어간다 */
async function phaseEnd(ctx: RoomContext, data: unknown): Promise<void> {
  const parsed = PhaseEndSchema.safeParse(data);
  if (!parsed.success) return;
  const { phase, match } = ctx.state;
  if (phase !== parsed.data.phase || match?.round !== parsed.data.round) return;
  switch (phase) {
    case "countdown":
      return enterPlaying(ctx);
    case "playing":
      return enterRoundResult(ctx);
    case "roundResult":
      return nextRound(ctx);
    case "final":
      return backToLobby(ctx);
  }
}

/** 경기가 거는 예약의 처리 함수 (kind → 함수) */
export const events: Record<string, EventHandler> = { [PHASE_EVENT]: phaseEnd };
