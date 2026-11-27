// B형 라운드 (ARCHITECTURE §6.1, §7): playing 동안만 틱 루프를 돌려 rules.step으로 상태를 진행하고
// 틱마다 스냅샷을 모두에게 보낸다. 입력은 변화가 있을 때만 오고, 서버는 틱마다 최신 입력을 쓴다.
//
// 입력은 왕복 지연만큼 늦게 도착한다. 그동안 서버는 이전 입력으로 내 캐릭터를 움직여, 방향을 바꾸면
// "이전 방향으로 가다가 꺾이는" 모양이 됐다. 그래서 입력에 "이 입력이 적용돼야 하는 첫 틱"(브라우저가 계산)을 받고,
// 늦게 도착했으면 그 틱부터 적용한 것처럼 rules.compensate로 이동만 되감아 맞춘다 (최대 MAX_LATE_TICKS, ADR-22).
// 스냅샷에는 참가자별로 반영한 마지막 입력 seq(ack)를 실어, 브라우저가 아직 반영 안 된 입력을 같은 방식으로 보정한다
//
// 라운드 상태는 메모리에만 둔다 (SPEC Q53): 틱마다 저장하면 rows written이 폭증하고, 배포 순간에는
// WebSocket이 어차피 모두 끊긴다. DO가 다시 시작해 이 상태를 잃으면 end()가 빈 순위를 돌려주고
// match가 점수 없이 다음 라운드로 넘어간다 (배포로 게임이 빠진 라운드와 같은 처리)
import {
  MAX_LATE_TICKS,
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
  /** 참가자별 마지막 seq (뒤처져 도착한 입력을 버린다). 스냅샷의 ack로도 보낸다 */
  seqs: Map<PlayerId, number>;
  /** 참가자별 지금 입력이 적용되기 시작한 틱 (다음 입력의 보정이 이보다 앞으로 가지 않게) */
  froms: Map<PlayerId, number>;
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
      froms: new Map(),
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
    // 늦게 도착한 입력: 브라우저가 정한 첫 틱(msg.tick)부터 이미 지나간 틱은 이전 입력으로 움직였다.
    // 그만큼(최대 MAX_LATE_TICKS, 직전 입력이 시작된 틱보다 앞으로는 가지 않게) 이동만 되감아 맞춘다
    const next = live.tick + 1;
    const from =
      msg.tick === undefined
        ? next
        : Math.min(next, Math.max(msg.tick, next - MAX_LATE_TICKS, live.froms.get(id) ?? 0));
    const late = next - from;
    if (late > 0 && live.rules.compensate) {
      try {
        live.state = live.rules.compensate(
          live.state,
          id,
          live.inputs.get(id),
          msg.i,
          late * live.dtMs,
        );
      } catch {
        // 모양을 믿을 수 없는 입력: 보정하지 않고 다음 틱부터 쓴다
      }
    }
    live.froms.set(id, from);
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
  ctx.broadcast({
    t: "snap",
    tick: live.tick,
    s: live.rules.encode(live.state),
    ack: Object.fromEntries(live.seqs),
  });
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
