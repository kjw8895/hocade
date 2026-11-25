// 경기 진행: 상태 머신 countdown → playing → roundResult → (다음 라운드 countdown | final) → lobby,
// endsAt 기반 예약, 라운드 형태별 runner 선택 (ARCHITECTURE §6.1, §6.2)
import {
  RoomPhaseSchema,
  blockedRounds,
  createRng,
  pickRoundGame,
  type ClientMsg,
  type GameKind,
  type GameModule,
  type GameRegistry,
  type RankEntry,
} from "@hocade/shared";
import { games } from "@hocade/games";
import { z } from "zod";
import type { EventHandler, Player, RoomContext } from "./context";
import { parallelRound } from "./parallelRound";
import { realtimeRound } from "./realtimeRound";

/** 라운드 시작 전 카운트다운. 이 동안 게임 설명을 보여 준다 (SPEC Q43, M3-10) */
export const COUNTDOWN_MS = 5_000;
/** 라운드 결과 화면 뒤 자동 진행 (SPEC Q18) */
export const ROUND_RESULT_MS = 6_000;
/** 최종 결과에서 방장이 다시하기를 누르지 않으면 이 시간 뒤 로비로 돌아간다 (SPEC Q43) */
export const FINAL_MS = 30_000;

/** 경기 중 라운드 runner로 가는 메시지 */
export type MatchMsg = Extract<ClientMsg, { t: "answer" | "input" }>;
/** 경기 시작(로비)·다시하기(최종 결과). 방장만 */
export type ControlMsg = Extract<ClientMsg, { t: "start" | "rematch" }>;

/** 라운드 형태별 실행기. playing에 들어갈 때 start, 끝날 때 end가 불린다. 시간이 걸리는 일은 ctx.schedule로 예약한다 */
export interface RoundRunner {
  start(ctx: RoomContext, game: GameModule, seed: number): void | Promise<void>;
  onMessage(ctx: RoomContext, player: Player, msg: MatchMsg): void | Promise<void>;
  onDisconnect(ctx: RoomContext, player: Player): void | Promise<void>;
  end(ctx: RoomContext): RankEntry[];
}

/** A형/B형 분기는 이 한 곳뿐이다. 팀전·턴제가 생기면 runner 파일을 더한다 */
export const runners: Record<GameKind, RoundRunner> = {
  parallel: parallelRound,
  realtime: realtimeRound,
};

/**
 * 페이즈 마감 예약. 경기에는 늘 하나뿐이라(key 없음) 새로 걸면 이전 것을 바꿔 쓴다.
 * data의 phase·round가 지금 상태와 같을 때만 넘어간다 (늦거나 두 번 온 알람 무시)
 */
const PHASE_EVENT = "phaseEnd";
const PhaseEndSchema = z.object({ phase: RoomPhaseSchema, round: z.number().int() });

const registered: GameRegistry = games;

/** 게임이 지원하지 않는 난이도는 기본 난이도로 (가장 가까운 값으로 바꾸는 규칙은 M5-1) */
function difficultyFor(game: GameModule, wanted: string): string {
  return game.manifest.difficulties.includes(wanted) ? wanted : game.manifest.defaultDifficulty;
}

function newSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]!;
}

/** 지금 라운드의 게임. 배포로 게임이 빠졌으면 undefined */
function currentGame(ctx: RoomContext): GameModule | undefined {
  const id = ctx.state.match?.gameId;
  return id === undefined ? undefined : registered[id];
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
  // 지정 게임이 지금 인원과 맞지 않거나 1인 후보가 없으면 시작하지 않는다 (SPEC Q15·Q17, 웹은 버튼을 막는다)
  if (blockedRounds(state.settings.rounds, state.players.length, registered).length > 0) {
    return ctx.send(player.playerId, { t: "error", code: "badSettings" });
  }
  return nextRound(ctx, 0, []);
}

/** answer·input을 playing 중인 라운드의 runner로 넘긴다. 그 밖의 페이즈에서는 무시한다 */
export async function handle(ctx: RoomContext, player: Player, msg: MatchMsg): Promise<void> {
  if (ctx.state.phase !== "playing" || !isSeated(ctx, player)) return;
  const game = currentGame(ctx);
  if (game) await runners[game.manifest.kind].onMessage(ctx, player, msg);
}

/**
 * after 라운드 다음으로: 지금 인원으로 할 수 있는 게임이 있는 첫 라운드의 카운트다운에 들어간다.
 * 그런 라운드가 남아 있지 않으면 최종 결과로 (건너뛴 라운드는 결과 없음, SPEC Q19).
 * 시작 때는 blockedRounds로 1라운드를 확인했으므로 늘 카운트다운으로 간다.
 * 인원은 자리 수(재접속 유예 중 포함)다. 경기 중 이탈자 제외는 M3-8
 *
 * @param played 이번 경기에서 앞 라운드들이 한 게임 id
 */
async function nextRound(ctx: RoomContext, after: number, played: string[]): Promise<void> {
  const state = ctx.state;
  const rng = createRng(newSeed());
  for (let round = after + 1; round <= state.settings.rounds.length; round++) {
    const slot = state.settings.rounds[round - 1]!;
    const id = pickRoundGame(slot, state.players.length, played, registered, rng);
    if (id) return enterCountdown(ctx, round, registered[id]!, [...played, id]);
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
  played: string[],
): Promise<void> {
  const state = ctx.state;
  const seed = newSeed();
  const endsAt = Date.now() + COUNTDOWN_MS;
  state.phase = "countdown";
  state.endsAt = endsAt;
  state.match = { round, gameId: game.manifest.id, seed, played };
  await enterPhase(ctx, {
    t: "round",
    round,
    gameId: game.manifest.id,
    gameVersion: game.manifest.version,
    seed,
    difficulty: difficultyFor(game, state.settings.difficulty),
    endsAt: endsAt + game.manifest.durationSec * 1000,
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

/** 플레이 끝: runner가 낸 순위를 보내고 결과 화면으로. 점수(N-1…0점)는 M3-3에서 scores에 채운다 */
async function enterRoundResult(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  const game = currentGame(ctx);
  const ranking = game ? runners[game.manifest.kind].end(ctx) : [];
  state.phase = "roundResult";
  state.endsAt = Date.now() + ROUND_RESULT_MS;
  await enterPhase(ctx, { t: "result", ranking, scores: {} });
}

/** 최종 결과. 마감 예약의 round는 마지막으로 한 라운드 번호다 */
async function enterFinal(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  state.phase = "final";
  state.endsAt = Date.now() + FINAL_MS;
  // 최종 순위·누적 점수는 M3-3에서 채운다
  await enterPhase(ctx, { t: "result", ranking: [], scores: {} });
}

/** 다시하기 또는 최종 결과 시간 끝: 로비로 돌아간다. 설정은 그대로 둔다 */
async function backToLobby(ctx: RoomContext): Promise<void> {
  const state = ctx.state;
  state.phase = "lobby";
  state.endsAt = null;
  state.match = null;
  await ctx.save();
  await ctx.cancel(PHASE_EVENT);
  ctx.broadcast({ t: "state", patch: { phase: "lobby", endsAt: null } });
}

/** 바뀐 페이즈를 저장하고 마감을 예약한 뒤, data(있으면)와 페이즈 patch를 보낸다 */
async function enterPhase(
  ctx: RoomContext,
  data?: Parameters<RoomContext["broadcast"]>[0],
): Promise<void> {
  const { phase, endsAt, match } = ctx.state;
  await ctx.save();
  await ctx.schedule(endsAt!, { kind: PHASE_EVENT, data: { phase, round: match!.round } });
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
      return nextRound(ctx, match.round, match.played);
    case "final":
      return backToLobby(ctx);
  }
}

/** 경기가 거는 예약의 처리 함수 (kind → 함수) */
export const events: Record<string, EventHandler> = { [PHASE_EVENT]: phaseEnd };
