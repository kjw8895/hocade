// 각자 진행형 라운드 (ARCHITECTURE §5.3b·§7, ADR-31): 몸끼리 부딪히지 않는 게임이라 사람마다 **자기 입력 순서대로** 진행한다.
//
// 입력 흐름: 브라우저는 걸음(1000 / tickRate ms)마다 입력 하나를 만들어(가만히 있어도) 번호(seq, 1부터)를 붙이고,
// 스냅샷 주기(snapshotRate)마다 걸음 tickRate / snapshotRate개를 한 메시지에 묶어 보낸다. seq n = 그 사람의 n번째 걸음.
// 밀린 걸음은 한 메시지에 최대 INPUT_MAX_PER_MESSAGE개씩 몰아 보낸다 (SPEC M5-52, ADR-35).
// 서버는 받는 즉시 그 사람 몸에 한 걸음씩 rules.step을 적용한다 — 틱 줄이 없어 네트워크가 늦어도 같은 입력 순서 → 같은 몸이고,
// 브라우저 예측(서버 몸 + ack 이후 내 입력)이 서버와 정확히 같다. 상대는 받은 스냅샷 그대로(조금 과거로) 그린다.
// - 실제 흐른 시간보다 LANE_MAX_AHEAD_MS 넘게 앞선 걸음, 제한시간을 넘는 걸음은 버린다 (속도 조작 방지)
// - LANE_MAX_BEHIND_MS 넘게 뒤처진 사람은 서버가 입력 없음으로 채운다 (끊긴 사람). 브라우저는 ack가 앞서 가면 거기서 이어 간다
// - 번호가 비면(끊긴 동안 보낸 것) 빈 걸음은 입력 없음이다
// 틱 타이머(snapshotRate, 기본 20Hz)는 스냅샷 전송, 뒤처진 사람 채우기, 모두 끝났는지 보기만 한다. playing에서만 돈다 (INFRA §5)
// 스냅샷 번호는 보낸 횟수가 아니라 흐른 시간 / snapMs다 — 브라우저가 번호로 시각을 잰다 (nextTick)
//
// 공유 사건 (SPEC M5-50, ADR-36): 게임에 emit·apply가 있으면 한 사람의 걸음이 낸 사건(미로탈출의 벽 부수기)을 받는 즉시
// 방의 world에 반영하고, 그 순간 사람마다 걸음 수를 at에 적는다. world는 방에 하나다 — 사건 뒤의 걸음은 누구든 새 world를,
// 그 전 걸음은 옛 world를 썼으므로 at과 맞는다. 사건 목록은 스냅샷마다 전부 싣는다 (브라우저 예측·씬이 같은 world를 만든다)
//
// 닿음 판정 (SPEC M5-104, ADR-53): 게임에 touch가 있으면 input의 주장 c(묶음 안 k번째 걸음의 몸이 그때 화면에 그리던 상대의
// 걸음 m 몸에 닿았다)를 그 걸음을 적용한 직후 확정한다. 사람마다 최근 몸 기록(history)을 두고, 주장한 사람의 걸음 몸과 상대의
// 걸음 m 몸으로 touch를 다시 돌린다 — 브라우저가 판정한 것과 같은 두 몸이라, 그 사이 무대가 바뀌지 않았으면 결과가 같다.
// 걸음이 검증 시간 상한(LANE_TOUCH_MAX_MS)보다 멀거나 기록이 없으면 거절한다. 사건에 넘기는 도착 걸음(laneArriveStep)은
// 흐른 걸음 + 앞섬 한도 + 1이라 그 순간 누구도 보냈을 수 없는 걸음이다. 받는 사람의 몸은 그때부터 바뀌므로, 사건이 그 브라우저에
// 닿기까지의 흔들림이 앞섬 한도보다 작으면 고쳐지지 않는다 (laneArriveStep)
//
// 라운드 상태는 메모리에만 둔다 (SPEC Q53, realtimeRound와 같다). DO가 다시 시작하면 end()가 빈 순위 → 점수 없이 넘어간다
import {
  createRng,
  laneTiming,
  difficultyFor,
  type GameModule,
  applyLaneEvents,
  emitLaneEvent,
  laneArriveStep,
  laneParticipants,
  touchLaneEvent,
  type LaneEvent,
  type LaneTouchClaim,
  type LaneRules,
  type LaneTiming,
  type LaneSnapshot,
  type PlayerId,
  type RankEntry,
} from "@hocade/shared";
import type { RoomContext } from "./context";
import { finishRoundAfter, type RoundRunner } from "./match";

interface Runner {
  body: unknown;
  /** 적용한 걸음 수 = 마지막으로 쓴 seq. 스냅샷의 ack */
  steps: number;
  /** 끝낸 걸음 수. 끝낸 뒤로는 입력을 받지 않는다 */
  finishedStep?: number;
  /** 걸음 → 그 걸음의 몸. 닿음 판정이 있는 게임만, 최근 historySteps걸음 (남이 내 과거 몸에 닿았다고 주장한다) */
  history?: Map<number, unknown>;
}

interface LiveRound {
  round: number;
  rules: LaneRules;
  cfg: unknown;
  /** 지금 무대 = 시드 world + events. 사건이 생기면 바뀐다 */
  world: unknown;
  /** 지금까지의 공유 사건 (적용 순서대로) */
  events: LaneEvent[];
  /** 플레이 시작 때 자리에 있던 참가자. 순위는 이 사람들로 매긴다 */
  runners: Map<PlayerId, Runner>;
  /** 걸음·스냅샷 간격, 제한시간 걸음 수(이것을 넘는 걸음은 버린다), 앞섬·뒤처짐 한도 */
  timing: LaneTiming;
  /** 플레이 시작 시각 (Date.now). 흐른 걸음 = (지금 − 시작) / stepMs */
  startedAt: number;
  /** 보낸 스냅샷 번호 = 플레이 시작부터 흐른 시간 / snapMs (nextTick) */
  tick: number;
  timer?: ReturnType<typeof setInterval>;
  /** 모두 끝나 제한시간 전에 끝났을 때 그 순간의 순위 */
  finished?: RankEntry[];
  /** 모두 끝난 뒤 라운드를 끝낼 때까지 기다리는 ms (매니페스트 allDoneEndSec, 없으면 0 = 바로, SPEC M5-69) */
  allDoneEndMs: number;
  /**
   * 몸 기록 길이 (걸음). 주장하는 사람은 흐른 걸음 − 뒤처짐 한도까지 늦을 수 있고 상대는 + 앞섬 한도까지 앞설 수 있어,
   * 그 차이 + 검증 시간 상한 + 한 묶음을 둔다. 닿음 판정이 없는 게임은 0 (기록하지 않는다)
   */
  historySteps: number;
}

const rounds = new WeakMap<RoomContext, LiveRound>();

function newRunner(body: unknown, historySteps: number): Runner {
  return historySteps > 0 ? { body, steps: 0, history: new Map([[0, body]]) } : { body, steps: 0 };
}

function laneRules(game: GameModule): LaneRules | null {
  return game.manifest.kind === "lane" ? (game.rules as LaneRules) : null;
}

function stopTick(live: LiveRound | undefined): void {
  if (live?.timer === undefined) return;
  clearInterval(live.timer);
  live.timer = undefined;
}

/**
 * 다음 스냅샷 번호 = 흐른 시간 / snapMs. 보낸 횟수로 세면 타이머가 늦게 불리는 만큼(실측 50ms → 약 52ms) 번호가 시간보다
 * 계속 밀리고, 번호로 시각을 재는 브라우저가 상대를 그릴 시점이 받은 스냅샷을 앞질러 상대가 보간 없이 툭툭 건너뛰었다
 * (SPEC M5-52 실기기 진단: 59초에 1.2초 밀림, 상대 멈춤 프레임 96%). 늦게 불리면 번호를 건너뛴다
 */
function nextTick(live: LiveRound): number {
  return Math.max(live.tick + 1, Math.floor((Date.now() - live.startedAt) / live.timing.snapMs));
}

/** 지금까지 실제로 흐른 걸음 수 */
function elapsedSteps(live: LiveRound): number {
  return Math.floor((Date.now() - live.startedAt) / live.timing.stepMs);
}

/** 사건 하나를 모두의 무대에 바로 반영한다. at은 그 순간 사람마다 걸음 수 (그다음 걸음부터 유효) */
function pushEvent(live: LiveRound, e: object): void {
  live.world = applyLaneEvents(live.rules, live.world, [{ e }]);
  const at: Record<PlayerId, number> = {};
  for (const [id, other] of live.runners) at[id] = other.steps;
  live.events.push({ e, at });
}

/** 남에게 생기는 효과의 첫 걸음: 지금 흐른 걸음 + 앞섬 한도 + 1 (SPEC M5-104) */
const arriveStep = (live: LiveRound) => laneArriveStep(elapsedSteps(live), live.timing);

/**
 * 한 걸음 적용. 공유 사건이 나오면 모두의 무대에 바로 반영하고, 끝났으면 끝낸 걸음을 적는다.
 * claims는 이 걸음에서 주장한 닿음 (SPEC M5-104) — 걸음을 적용한 몸으로 하나씩 확정한다
 */
function advance(
  live: LiveRound,
  id: PlayerId,
  r: Runner,
  input: unknown,
  claims: readonly LaneTouchClaim[] = [],
): void {
  const before = r.body;
  r.body = live.rules.step(live.world, before, input, live.timing.stepMs);
  r.steps += 1;
  if (r.history) {
    r.history.set(r.steps, r.body);
    r.history.delete(r.steps - live.historySteps);
  }
  const e = emitLaneEvent(live.rules, live.world, before, r.body, arriveStep(live));
  if (e !== undefined) pushEvent(live, e);
  for (const c of claims) {
    const target = live.runners.get(c.to);
    const seen = target?.history?.get(c.m);
    if (seen === undefined) continue; // 기록 밖(상한보다 오래됐거나 아직 없는 걸음) 또는 참가자가 아님
    const t = touchLaneEvent(
      live.rules,
      live.world,
      { id, body: r.body, step: r.steps },
      { id: c.to, body: seen, step: c.m },
      arriveStep(live),
      live.timing,
    );
    if (t !== undefined) pushEvent(live, t);
  }
  if (live.rules.finished(live.world, r.body)) r.finishedStep = r.steps;
}

function snapshot(live: LiveRound): LaneSnapshot {
  const bodies: Record<PlayerId, unknown> = {};
  const done: Record<PlayerId, number> = {};
  for (const [id, r] of live.runners) {
    bodies[id] = live.rules.encode(r.body);
    if (r.finishedStep !== undefined) done[id] = r.finishedStep;
  }
  const out: LaneSnapshot = { bodies };
  if (Object.keys(done).length > 0) out.done = done;
  // 복사해 싣는다: 보낸 메시지가 뒤에 생긴 사건으로 바뀌지 않게 (사건 하나하나는 바꾸지 않는다)
  if (live.events.length > 0) out.events = live.events.slice();
  return out;
}

function acks(live: LiveRound): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const [id, r] of live.runners) out[id] = r.steps;
  return out;
}

function ranking(live: LiveRound): RankEntry[] {
  return live.rules.ranking(
    [...live.runners].map(([playerId, r]) => ({
      playerId,
      body: r.body,
      ...(r.finishedStep === undefined ? {} : { finishedStep: r.finishedStep }),
    })),
    live.cfg,
  );
}

const allDone = (live: LiveRound) =>
  [...live.runners.values()].every((r) => r.finishedStep !== undefined);

export const laneRound: RoundRunner = {
  /** 플레이 시작: 무대와 사람마다 시작 몸을 만들고 틱 타이머를 건다 (match가 playing에 들어갈 때만 부른다) */
  start(ctx, game, seed) {
    stopTick(rounds.get(ctx));
    rounds.delete(ctx);
    const rules = laneRules(game);
    if (!rules) return;
    const cfg = rules.config(difficultyFor(game, ctx.state.settings.difficulty));
    const world = rules.world(
      createRng(seed),
      cfg,
      laneParticipants(ctx.state.players.map((p) => p.id)),
    );
    const timing = laneTiming(game.manifest);
    const historySteps = rules.touch
      ? timing.behindSteps + timing.aheadSteps + timing.touchSteps + timing.stepsPerMessage + 1
      : 0;
    const live: LiveRound = {
      round: ctx.state.match!.round,
      rules,
      cfg,
      world,
      events: [],
      runners: new Map(
        ctx.state.players.map((p) => [
          p.id,
          newRunner(rules.start(world, { id: p.id, index: p.index }, cfg), historySteps),
        ]),
      ),
      timing,
      startedAt: Date.now(),
      tick: 0,
      allDoneEndMs: (game.manifest.allDoneEndSec ?? 0) * 1000,
      historySteps,
    };
    rounds.set(ctx, live);
    // 첫 화면이 비지 않도록 시작 상태를 바로 보낸다. 브라우저는 이것을 받고 걸음을 시작한다
    ctx.broadcast({ t: "snap", tick: 0, s: snapshot(live), ack: acks(live) });
    live.timer = setInterval(() => void runTick(ctx, live), timing.snapMs);
  },

  /** input만 받는다. 받는 즉시 그 사람 몸에 걸음마다 적용한다 (값의 범위는 게임 규칙이 믿지 않고 걸러낸다) */
  async onMessage(ctx, _game, player, msg) {
    const live = rounds.get(ctx);
    if (msg.t !== "input" || !live || live.round !== ctx.state.match?.round) return;
    const r = live.runners.get(player.playerId);
    if (!r) return;
    const { maxSteps, aheadSteps } = live.timing;
    const limit = Math.min(maxSteps, elapsedSteps(live) + aheadSteps);
    for (let k = 0; k < msg.i.length; k++) {
      const seq = msg.seq + k;
      if (r.finishedStep !== undefined || seq > limit) break;
      if (seq <= r.steps) continue; // 이미 쓴 걸음 (재전송, 서버가 채운 걸음)
      while (r.steps < seq - 1 && r.finishedStep === undefined) {
        advance(live, player.playerId, r, undefined);
      }
      const claims = msg.c?.filter((c) => c.k === k);
      if (r.finishedStep === undefined) advance(live, player.playerId, r, msg.i[k], claims);
    }
    if (r.finishedStep !== undefined && allDone(live)) await finishEarly(ctx, live);
  },

  // 경기 중 이탈은 따로 처리하지 않는다: 뒤처진 사람으로 서버가 입력 없음을 채운다 (SPEC Q19)
  onDisconnect() {},

  /** 라운드 끝: 틱을 멈추고 순위를 돌려준다. DO가 다시 시작해 메모리를 잃었으면 빈 순위 (SPEC Q53) */
  end(ctx) {
    const live = rounds.get(ctx);
    stopTick(live);
    rounds.delete(ctx);
    if (!live) return [];
    return live.finished ?? ranking(live);
  },
};

/**
 * 모두 끝났다: 제한시간을 기다리지 않고 결과로 넘어간다 (allDoneEndSec가 있으면 그 초 뒤, 없으면 바로 — SPEC M5-69).
 * 더 걸을 사람이 없으니 틱은 여기서 멈추고 순위도 지금 정한다. 마지막 걸음이 보이도록 스냅샷을 한 번 더 보낸다
 */
async function finishEarly(ctx: RoomContext, live: LiveRound): Promise<void> {
  if (live.finished) return;
  stopTick(live);
  live.finished = ranking(live);
  live.tick = nextTick(live);
  ctx.broadcast({ t: "snap", tick: live.tick, s: snapshot(live), ack: acks(live) });
  await finishRoundAfter(ctx, live.round, live.allDoneEndMs);
}

/**
 * 한 틱: 뒤처진 사람을 채우고 스냅샷을 보낸다. 지금 상태와 맞지 않으면(로비 복귀, 다음 라운드, 방 정리) 스스로 멈춘다
 */
async function runTick(ctx: RoomContext, live: LiveRound): Promise<void> {
  if (rounds.get(ctx) !== live) return stopTick(live);
  if (ctx.state.phase !== "playing" || ctx.state.match?.round !== live.round) {
    return stopTick(live);
  }
  const floor = Math.min(live.timing.maxSteps, elapsedSteps(live) - live.timing.behindSteps);
  for (const [id, r] of live.runners) {
    while (r.steps < floor && r.finishedStep === undefined) advance(live, id, r, undefined);
  }
  if (allDone(live)) return finishEarly(ctx, live);
  live.tick = nextTick(live);
  ctx.broadcast({ t: "snap", tick: live.tick, s: snapshot(live), ack: acks(live) });
}

/** 테스트용: 지금 라운드의 사람마다 걸음 수·끝낸 걸음 (없으면 undefined) */
export function peekLane(
  ctx: RoomContext,
): ReadonlyMap<PlayerId, { body: unknown; steps: number; finishedStep?: number }> | undefined {
  return rounds.get(ctx)?.runners;
}
