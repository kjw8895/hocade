// B형 라운드 (ARCHITECTURE §6.1, §7): playing 동안만 틱 루프를 돌려 rules.step으로 상태를 진행하고
// 틱마다 스냅샷을 모두에게 보낸다. 입력은 변화가 있을 때만 오고, 서버는 틱마다 최신 입력을 쓴다.
//
// 라운드 상태는 메모리에만 둔다 (SPEC Q53): 틱마다 저장하면 rows written이 폭증하고, 배포 순간에는
// WebSocket이 어차피 모두 끊긴다. DO가 다시 시작해 이 상태를 잃으면 end()가 빈 순위를 돌려주고
// match가 점수 없이 다음 라운드로 넘어간다 (배포로 게임이 빠진 라운드와 같은 처리)
import {
  createRng,
  difficultyFor,
  type GameModule,
  type PlayerId,
  type PlayerSlot,
  type RankEntry,
  type RealtimeRules,
  type Rng,
} from "@hocade/shared";
import type { RoomContext } from "./context";
import { finishRoundNow, type RoundRunner } from "./match";

/** 틱 사이에 눌렸다 떼어진 버튼도 다음 틱에 한 번 눌린 것으로 본다 (ARCHITECTURE §7, 웹 localLoop.ts와 같은 규칙) */
const BUTTONS = ["action1", "action2"] as const;

/** 매니페스트에 tickRate가 없을 때 (ARCHITECTURE §7) */
export const DEFAULT_TICK_RATE = 20;

interface LiveRound {
  round: number;
  /** 플레이 시작 때 자리에 있던 참가자. 순위는 이 사람들로 매긴다 */
  participants: PlayerId[];
  rules: RealtimeRules;
  rng: Rng;
  state: unknown;
  tick: number;
  elapsedMs: number;
  dtMs: number;
  /** 참가자별 최신 입력 */
  inputs: Map<PlayerId, unknown>;
  /** 참가자별 마지막 seq (뒤처져 도착한 입력을 버린다) */
  seqs: Map<PlayerId, number>;
  /** 이번 틱까지 한 번이라도 눌린 버튼 */
  pressed: Map<PlayerId, Set<string>>;
  timer?: ReturnType<typeof setInterval>;
  /** isOver로 제한시간 전에 끝났을 때 그 순간의 순위 */
  finished?: RankEntry[];
}

const rounds = new WeakMap<RoomContext, LiveRound>();

function realtimeRules(game: GameModule): RealtimeRules | null {
  return game.manifest.kind === "realtime" ? (game.rules as RealtimeRules) : null;
}

function stopTick(live: LiveRound | undefined): void {
  if (live?.timer === undefined) return;
  clearInterval(live.timer);
  live.timer = undefined;
}

/** 이 틱에 쓸 입력 한 벌. 입력이 없던 사람은 키가 없다 (game.ts InputFrame) */
function inputFrame(live: LiveRound): Record<PlayerId, unknown> {
  const frame: Record<PlayerId, unknown> = {};
  for (const id of live.participants) {
    const latest = live.inputs.get(id);
    const pressed = live.pressed.get(id);
    if (latest === undefined && pressed === undefined) continue;
    const base = (latest ?? {}) as Record<string, unknown>;
    frame[id] =
      pressed === undefined
        ? base
        : { ...base, ...Object.fromEntries([...pressed].map((k) => [k, true])) };
  }
  return frame;
}

export const realtimeRound: RoundRunner = {
  /**
   * 플레이 시작: 지금 자리에 있는 사람으로 상태를 만들고 틱 타이머를 건다.
   * match가 playing에 들어갈 때만 부르므로 로비·카운트다운에서는 타이머가 없다 (INFRA §5 비용 규칙)
   */
  start(ctx, game, seed) {
    stopTick(rounds.get(ctx));
    rounds.delete(ctx);
    const rules = realtimeRules(game);
    if (!rules) return;
    const slots: PlayerSlot[] = ctx.state.players.map((p) => ({ id: p.id, index: p.index }));
    const rng = createRng(seed);
    const cfg = rules.config(difficultyFor(game, ctx.state.settings.difficulty));
    const live: LiveRound = {
      round: ctx.state.match!.round,
      participants: slots.map((s) => s.id),
      rules,
      rng,
      state: rules.init(slots, rng, cfg),
      tick: 0,
      elapsedMs: 0,
      dtMs: 1000 / (game.manifest.tickRate ?? DEFAULT_TICK_RATE),
      inputs: new Map(),
      seqs: new Map(),
      pressed: new Map(),
    };
    rounds.set(ctx, live);
    // 첫 화면이 비지 않도록 시작 상태를 바로 보낸다
    ctx.broadcast({ t: "snap", tick: 0, s: rules.encode(live.state) });
    live.timer = setInterval(() => void runTick(ctx, live), live.dtMs);
  },

  /** input만 받는다. 값의 범위는 게임 규칙이 믿지 않고 걸러낸다 (poke-out/rules.ts sanitize) */
  onMessage(ctx, _game, player, msg) {
    const live = rounds.get(ctx);
    if (msg.t !== "input" || !live || live.round !== ctx.state.match?.round) return;
    const id = player.playerId;
    if (!live.participants.includes(id)) return;
    const last = live.seqs.get(id);
    if (last !== undefined && msg.seq <= last) return; // 뒤처져 도착한 입력
    live.seqs.set(id, msg.seq);
    live.inputs.set(id, msg.i);
    // 틱 사이에 눌렀다 뗀 버튼이 씹히지 않게 기억해 둔다
    const i = msg.i as Record<string, unknown> | null | undefined;
    for (const key of BUTTONS) {
      if (i && i[key] === true) {
        const set = live.pressed.get(id) ?? new Set<string>();
        set.add(key);
        live.pressed.set(id, set);
      }
    }
  },

  // 경기 중 이탈은 따로 처리하지 않는다: 입력이 없는 참가자와 같다 (SPEC Q19)
  onDisconnect() {},

  /**
   * 라운드 끝: 틱을 멈추고 순위를 돌려준다. 제한시간 전에 끝났으면 그때 고정해 둔 순위를 쓴다.
   * DO가 다시 시작해 메모리를 잃었으면 빈 순위 → match가 점수 없이 넘어간다 (SPEC Q53)
   */
  end(ctx) {
    const live = rounds.get(ctx);
    stopTick(live);
    rounds.delete(ctx);
    if (!live) return [];
    return live.finished ?? live.rules.ranking(live.state);
  },
};

/**
 * 한 틱. 지금 상태와 맞지 않으면(로비 복귀, 다음 라운드, 방 정리) 스스로 멈춘다 —
 * playing이 아닌 동안 타이머가 돌면 DO가 잠들지 못한다 (INFRA §5)
 */
async function runTick(ctx: RoomContext, live: LiveRound): Promise<void> {
  if (rounds.get(ctx) !== live) return stopTick(live);
  if (ctx.state.phase !== "playing" || ctx.state.match?.round !== live.round) {
    return stopTick(live);
  }
  live.state = live.rules.step(live.state, inputFrame(live), live.dtMs, live.rng);
  live.pressed.clear();
  live.elapsedMs += live.dtMs;
  live.tick += 1;
  ctx.broadcast({ t: "snap", tick: live.tick, s: live.rules.encode(live.state) });
  if (!live.rules.isOver(live.state, live.elapsedMs)) return;
  // 마지막 한 명이 남았다 (또는 게임이 끝났다): 제한시간을 기다리지 않고 결과로 넘어간다
  stopTick(live);
  live.finished = live.rules.ranking(live.state);
  await finishRoundNow(ctx, live.round);
}

/** 테스트용: 지금 라운드 상태 (없으면 undefined) */
export function peekRound(ctx: RoomContext): unknown {
  return rounds.get(ctx)?.state;
}
