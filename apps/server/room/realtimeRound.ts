// B형 라운드 (ARCHITECTURE §6.1, §7): playing 동안만 틱 루프를 돌려 rules.step으로 상태를 진행하고
// 틱마다 스냅샷을 모두에게 보낸다.
//
// 입력 흐름 (ADR-23·ADR-27): 브라우저는 틱마다 입력 하나를 만들어 번호(seq)를 붙여 보낸다 (INPUT_BATCH개씩, 지금은 틱마다).
// 서버는 사람마다 받은 입력을 줄에 쌓아 **틱마다 하나씩, 받은 순서대로** 쓴다. 스냅샷에는 사람마다 쓴 마지막 seq(ack)를 실어,
// 브라우저는 서버 상태 위에 ack 이후의 자기 입력을 한 틱씩 그대로 다시 적용한다 — 쓰는 입력·순서·틱 수가 같아
// 지연이 있어도 예측이 어긋나지 않는다. 줄이 마르면 그 틱은 입력 없음(제자리)이고, JITTER_TARGET개가 쌓일 때까지 기다렸다 다시 쓴다.
// 브라우저는 상대를 받은 스냅샷 그대로(조금 과거로) 그린다 — 상대 입력을 싣지 않는다 (ADR-26)
//
// 되감기 판정 (M4-22, ADR-28): 입력마다 그때 화면에 상대를 그리던 서버 틱(view)이 온다. 서버는 지난 MAX_REWIND_TICKS틱 상태를
// 들고 있다가, 입력을 쓰는 틱에서 lag = 틱 − view를 구해 그만큼 과거 상태를 step의 views로 넘긴다 (입력이 없는 틱은 마지막 lag) —
// 찌르기는 찌른 사람 화면 그대로 맞는다. 줄 때문에 입력이 예측보다 이르거나 늦게 쓰여도 되감는 시점은 화면과 같다.
// 스냅샷에 사람마다 lag를 실어 브라우저 예측도 같은 views로 판정한다
//
// 라운드 상태는 메모리에만 둔다 (SPEC Q53): 틱마다 저장하면 rows written이 폭증하고, 배포 순간에는
// WebSocket이 어차피 모두 끊긴다. DO가 다시 시작해 이 상태를 잃으면 end()가 빈 순위를 돌려주고
// match가 점수 없이 다음 라운드로 넘어간다 (배포로 게임이 빠진 라운드와 같은 처리)
import {
  JITTER_TARGET,
  MAX_QUEUE,
  MAX_REWIND_TICKS,
  createRng,
  rewindLag,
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
  /** 참가자별 입력 줄 (ADR-23) */
  streams: Map<PlayerId, InputStream>;
  /** 지난 상태 (틱 → 그 틱이 끝난 상태). 되감기 판정용으로 MAX_REWIND_TICKS틱만 둔다 (M4-22) */
  history: Map<number, unknown>;
  timer?: ReturnType<typeof setInterval>;
  /** isOver로 제한시간 전에 끝났을 때 그 순간의 순위 */
  finished?: RankEntry[];
}

/** 한 사람의 입력 줄 */
interface InputStream {
  /** 아직 쓰지 않은 입력 (seq 순서). view는 그 입력을 만들 때 화면에 상대를 그리던 서버 틱 */
  queue: { seq: number; i: unknown; view?: number }[];
  /** 받은 마지막 seq (중복·뒤처져 온 것을 버린다) */
  last: number;
  /** 쓴 마지막 seq. 스냅샷의 ack */
  ack?: number;
  /** 쓴 마지막 입력의 되감기 틱 수 (쓴 틱 − view). 입력이 없는 틱에도 이 값으로 되감는다 */
  lag: number;
  /** 줄이 말라 JITTER_TARGET개가 쌓이기를 기다리는 중 */
  buffering: boolean;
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

/**
 * 이 틱에 쓸 입력 한 벌: 사람마다 줄에서 하나씩 꺼낸다. 줄이 비었으면 그 사람은 키가 없다(입력 없음 = 제자리, game.ts InputFrame).
 * 줄이 마른 뒤에는 JITTER_TARGET개가 쌓일 때까지 기다린다 (지금은 1 = 오는 대로 바로, Q65)
 */
function inputFrame(live: LiveRound, tick: number): Record<PlayerId, unknown> {
  const frame: Record<PlayerId, unknown> = {};
  for (const [id, st] of live.streams) {
    if (st.buffering && st.queue.length >= JITTER_TARGET) st.buffering = false;
    const next = st.buffering ? undefined : st.queue.shift();
    if (!next) {
      st.buffering = true;
      continue;
    }
    frame[id] = next.i;
    st.ack = next.seq;
    st.lag = rewindLag(tick, next.view);
  }
  return frame;
}

/** 이번 틱(tick)에 사람마다 화면에 보이던 과거 상태. lag가 0이거나 그 틱 상태가 없으면 넣지 않는다 (지금 상태로 판정) */
function views(live: LiveRound, tick: number): Record<PlayerId, unknown> {
  const out: Record<PlayerId, unknown> = {};
  for (const [id, st] of live.streams) {
    const seen = st.lag > 0 ? live.history.get(tick - st.lag) : undefined;
    if (seen !== undefined) out[id] = seen;
  }
  return out;
}

/** 스냅샷의 lag: 사람마다 지금 되감는 틱 수 (0은 뺀다) */
function lags(live: LiveRound): Record<PlayerId, number> | undefined {
  const out: Record<PlayerId, number> = {};
  for (const [id, st] of live.streams) if (st.lag > 0) out[id] = st.lag;
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 스냅샷의 ack: 사람마다 쓴 마지막 seq */
function acks(live: LiveRound): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const [id, st] of live.streams) if (st.ack !== undefined) out[id] = st.ack;
  return out;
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
      streams: new Map(),
      history: new Map(),
    };
    live.history.set(0, live.state);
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
    const st = live.streams.get(id) ?? { queue: [], last: -1, buffering: true, lag: 0 };
    const view = msg.view;
    live.streams.set(id, st);
    // 틱마다 하나씩 온 입력을 번호 순서대로 줄에 쌓는다. 이미 받은 번호(재전송·뒤처짐)는 버린다
    msg.i.forEach((input, k) => {
      const seq = msg.seq + k;
      if (seq <= st.last) return;
      st.last = seq;
      st.queue.push({ seq, i: input, view });
    });
    // 너무 많이 쌓이면 오래된 것부터 버린다: 빨리 보내도 빨라지지 않고, 지연이 한없이 늘지 않는다
    if (st.queue.length > MAX_QUEUE) st.queue = st.queue.slice(-MAX_QUEUE);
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
  const tick = live.tick + 1;
  const frame = inputFrame(live, tick); // 먼저 꺼내야 이번 틱 입력의 lag로 되감는다
  live.state = live.rules.step(live.state, frame, live.dtMs, live.rng, views(live, tick));
  live.elapsedMs += live.dtMs;
  live.tick = tick;
  // step은 새 상태를 만들어 돌려주므로(게임 계약) 지난 상태를 그대로 들고 있어도 바뀌지 않는다
  live.history.set(tick, live.state);
  live.history.delete(tick - MAX_REWIND_TICKS);
  const lag = lags(live);
  ctx.broadcast({
    t: "snap",
    tick,
    s: live.rules.encode(live.state),
    ack: acks(live),
    ...(lag ? { lag } : {}),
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
