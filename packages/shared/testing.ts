// 게임 계약 테스트 하네스 (ARCHITECTURE §5.6). 테스트 러너에 의존하지 않는 순수 검사이고,
// 각 게임 테스트에서 `expect(checkRealtimeContract(...)).toEqual([])`처럼 쓴다.
// 테스트 전용이라 index.ts에서 내보내지 않는다 (`@hocade/shared/testing`으로 import).
import type {
  BoardRules,
  GameManifest,
  GameMode,
  InputFrame,
  LaneRules,
  ParallelRules,
  PlayerSlot,
  RankEntry,
  RealtimeRules,
  StandardInput,
} from "./game";
import { gameGroup } from "./game";
import { emitLaneEvent, laneParticipants, laneTiming, touchLaneEvent } from "./netcode";
import { createRng, type Rng } from "./rng";

export type ContractCheck =
  | "manifest"
  | "config"
  | "init"
  | "forbidden-api"
  | "determinism"
  | "roundtrip"
  | "step-rng"
  | "step-pure"
  | "ranking"
  | "generate"
  | "score"
  | "events";

export interface ContractIssue {
  check: ContractCheck;
  message: string;
}

const MAX_ROOM = 12;
const SEED = 20261125;
const INPUT_SEED = 7;
const DEFAULT_TICK_RATE = 20;
const MAX_STEPS = 2000;
const GAME_MODES: readonly string[] = ["room", "daily"] satisfies readonly GameMode[];

// ── 매니페스트 ─────────────────────────────────────────

export function checkManifest(manifest: GameManifest): ContractIssue[] {
  const issues: ContractIssue[] = [];
  const bad = (message: string) => issues.push({ check: "manifest", message });
  const { min, max } = manifest.players;

  if (!Number.isInteger(min) || !Number.isInteger(max)) bad("players.min·max는 정수");
  if (min < 1) bad(`players.min(${min}) < 1`);
  if (max > MAX_ROOM) bad(`players.max(${max}) > 방 최대 인원 ${MAX_ROOM}`);
  if (min > max) bad(`players.min(${min}) > players.max(${max})`);
  // solo 예외는 혼자가 원래 안 되는 게임(min ≥ 2)에만 뜻이 있고, 2명이 빠지는 눈치 숫자처럼 min ≥ 3을 전제한다
  if (manifest.players.solo !== undefined && min < 3)
    bad(`players.solo는 players.min ≥ 3일 때만 (${min})`);
  // 할 수 있는 곳 (SPEC M10-49). []은 내린 게임. 오늘의 도전 전용 게임은 혼자만 확인하므로 인원을 1명으로 둔다
  if (manifest.modes !== undefined) {
    const modes = manifest.modes;
    if (modes.some((m) => !GAME_MODES.includes(m))) bad(`modes에 모르는 값 (${modes.join(", ")})`);
    if (new Set(modes).size !== modes.length) bad(`modes에 같은 값이 두 번 (${modes.join(", ")})`);
    if (modes.includes("daily") && !modes.includes("room") && (min !== 1 || max !== 1)) {
      bad(`오늘의 도전 전용 게임은 players {min: 1, max: 1} (${min}~${max})`);
    }
  }
  if (manifest.difficulties.length === 0) bad("difficulties가 비어 있음");
  if (!manifest.difficulties.includes(manifest.defaultDifficulty)) {
    bad(`defaultDifficulty(${manifest.defaultDifficulty})가 difficulties에 없음`);
  }
  if (!(manifest.durationSec > 0)) bad(`durationSec(${manifest.durationSec}) ≤ 0`);
  // 소수 자리 표시 (SPEC Q135): 점수(points)만, 1 또는 2
  const decimals = manifest.scoring.decimals;
  if (decimals !== undefined) {
    const metric = manifest.scoring.metric;
    if (metric === "points") {
      if (decimals !== 1 && decimals !== 2)
        bad(`scoring.decimals(${decimals})는 points에서 1 또는 2`);
    } else if (metric === "time") {
      if (decimals !== 1 && decimals !== 2 && decimals !== 3) {
        bad(`scoring.decimals(${decimals})는 time에서 1~3`);
      }
    } else bad("scoring.decimals는 metric points·time 전용");
  }
  if (
    manifest.revealSec !== undefined &&
    !(Number.isInteger(manifest.revealSec) && manifest.revealSec > 0)
  ) {
    bad(`revealSec(${manifest.revealSec})는 양의 정수`);
  }
  // 모두 끝나면 N초 뒤 종료 (SPEC M5-69): 판형·lane만 "끝났다"를 안다
  if (manifest.allDoneEndSec !== undefined) {
    if (manifest.kind !== "board" && manifest.kind !== "lane") {
      bad("allDoneEndSec는 board·lane 전용");
    } else if (!(Number.isInteger(manifest.allDoneEndSec) && manifest.allDoneEndSec >= 0)) {
      bad(`allDoneEndSec(${manifest.allDoneEndSec})는 0 이상 정수`);
    }
  }
  // 마감 뒤 받는 시간 (SPEC Q122): 판형만 서버가 받은 시각으로 마감을 본다
  if (manifest.lateMs !== undefined) {
    if (manifest.kind !== "board") bad("lateMs는 board 전용");
    else if (!(
      Number.isInteger(manifest.lateMs) &&
      manifest.lateMs >= 0 &&
      manifest.lateMs <= 1000
    )) {
      bad(`lateMs(${manifest.lateMs})는 0~1000 정수`);
    }
  }
  // 세로 캔버스 비율 (ADR-49): 웹 GameStage가 아는 값만
  if (manifest.stageAspect !== undefined && !["9:16", "3:4"].includes(manifest.stageAspect)) {
    bad(`stageAspect(${String(manifest.stageAspect)})는 "9:16" 또는 "3:4"`);
  }
  if (manifest.input.actions.length === 0) bad("input.actions가 비어 있음");
  if (manifest.tickRate !== undefined) {
    if (gameGroup(manifest) !== "live") {
      bad("tickRate는 실시간형(realtime·lane) 전용");
    } else if (!(manifest.tickRate > 0)) bad(`tickRate(${manifest.tickRate}) ≤ 0`);
  }
  if (manifest.snapshotRate !== undefined) {
    if (manifest.kind !== "lane") bad("snapshotRate는 lane 전용");
    else if (!(manifest.snapshotRate > 0)) bad(`snapshotRate(${manifest.snapshotRate}) ≤ 0`);
    else if (manifest.snapshotRate > (manifest.tickRate ?? DEFAULT_TICK_RATE)) {
      bad(`snapshotRate(${manifest.snapshotRate})가 tickRate보다 큼`);
    }
  }
  return issues;
}

// ── 한 무대형 ────────────────────────────────────────────────

export interface RealtimeContractOptions<Input> {
  /** 무작위 입력 생성기. 없으면 manifest.input.actions로 StandardInput을 만든다 */
  randomInput?: (rng: Rng) => Input;
  /** 시뮬레이션 틱 수. 기본: durationSec × tickRate (최대 2000) */
  steps?: number;
}

export function checkRealtimeContract<Cfg, State, Input>(
  manifest: GameManifest,
  rules: RealtimeRules<Cfg, State, Input>,
  options: RealtimeContractOptions<Input> = {},
): ContractIssue[] {
  const issues = checkManifest(manifest);
  if (manifest.kind !== "realtime") {
    issues.push({ check: "manifest", message: `kind가 realtime이 아님 (${manifest.kind})` });
  }
  if (issues.length > 0) return issues;

  const tickRate = manifest.tickRate ?? DEFAULT_TICK_RATE;
  const dtMs = 1000 / tickRate;
  const steps = options.steps ?? Math.min(manifest.durationSec * tickRate, MAX_STEPS);
  const randomInput =
    options.randomInput ??
    ((rng: Rng) => randomStandardInput(rng, manifest.input.actions) as Input);
  const counts = [...new Set([manifest.players.min, manifest.players.max])];

  for (const difficulty of manifest.difficulties) {
    const cfg = guard(issues, "config", `config("${difficulty}")`, () => rules.config(difficulty));
    if (cfg === FAILED) continue;

    for (const count of counts) {
      const label = `난이도 ${difficulty}, ${count}명`;
      const players = slots(count);
      const runA = simulate(rules, cfg, players, steps, dtMs, randomInput);
      if ("issue" in runA) {
        issues.push({ ...runA.issue, message: `${label}: ${runA.issue.message}` });
        continue;
      }
      const runB = simulate(rules, cfg, players, steps, dtMs, randomInput);
      if ("issue" in runB) {
        issues.push({ ...runB.issue, message: `${label}: ${runB.issue.message}` });
        continue;
      }

      const diverged = runA.trace.findIndex((s, i) => s !== runB.trace[i]);
      if (diverged !== -1) {
        issues.push({
          check: "determinism",
          message: `${label}: 같은 시드·입력인데 ${diverged}번째 틱 상태가 다름`,
        });
        continue;
      }

      const rt = checkRoundtrip(rules, runA, dtMs);
      if (rt) issues.push({ check: "roundtrip", message: `${label}: ${rt}` });

      const sr = checkStepIgnoresRng(rules, runA, dtMs);
      if (sr) issues.push({ check: "step-rng", message: `${label}: ${sr}` });

      const sp = checkStepPure(rules, runA, dtMs);
      if (sp) issues.push({ check: "step-pure", message: `${label}: ${sp}` });

      const rk = checkRanking(rules, runA.state, players);
      if (rk) issues.push({ check: "ranking", message: `${label}: ${rk}` });
    }
  }
  return issues;
}

interface SimResult<State> {
  state: State;
  /** 각 틱의 encode 결과(JSON 문자열). [0]은 init 직후 */
  trace: string[];
  /** 왕복 검사에 쓰는 중간 지점 상태와 그다음 틱 입력·rng 상태 */
  mid: { state: State; inputs: InputFrame<unknown>; rngState: number; next: string };
}

function simulate<Cfg, State, Input>(
  rules: RealtimeRules<Cfg, State, Input>,
  cfg: Cfg,
  players: PlayerSlot[],
  steps: number,
  dtMs: number,
  randomInput: (rng: Rng) => Input,
): SimResult<State> | { issue: ContractIssue } {
  const rng = createRng(SEED);
  const inputRng = createRng(INPUT_SEED);
  const midAt = Math.floor(steps / 2);
  try {
    return withForbiddenApis(() => {
      let state = rules.init(players, rng, cfg);
      const trace = [JSON.stringify(rules.encode(state))];
      let mid: SimResult<State>["mid"] | undefined;
      let elapsed = 0;
      for (let i = 0; i < steps && !rules.isOver(state, elapsed); i++) {
        const inputs: Record<string, Input> = {};
        for (const p of players) inputs[p.id] = randomInput(inputRng);
        const before = state;
        const rngState = rng.getState();
        state = rules.step(state, inputs, dtMs, rng);
        elapsed += dtMs;
        const encoded = JSON.stringify(rules.encode(state));
        trace.push(encoded);
        if (i === midAt || mid === undefined) {
          mid = { state: before, inputs, rngState, next: encoded };
        }
      }
      if (!mid) throw new Error("시뮬레이션이 한 틱도 돌지 않음 (init 직후 isOver)");
      return { state, trace, mid };
    });
  } catch (e) {
    const check: ContractCheck = e instanceof ForbiddenApiError ? "forbidden-api" : "init";
    return { issue: { check, message: errorMessage(e) } };
  }
}

function checkRoundtrip<Cfg, State, Input>(
  rules: RealtimeRules<Cfg, State, Input>,
  run: SimResult<State>,
  dtMs: number,
): string | undefined {
  try {
    const encoded = JSON.stringify(rules.encode(run.mid.state));
    const decoded = rules.decode(JSON.parse(encoded));
    if (JSON.stringify(rules.encode(decoded)) !== encoded) {
      return "encode → decode → encode 결과가 다름";
    }
    // decode한 상태에서 이어 가도 원래와 같은 다음 상태가 나와야 한다 (DO 복구·스냅샷 전제)
    const rng = createRng(0);
    rng.setState(run.mid.rngState);
    const next = rules.step(decoded, run.mid.inputs as InputFrame<Input>, dtMs, rng);
    if (JSON.stringify(rules.encode(next)) !== run.mid.next) {
      return "decode한 상태에서 step한 결과가 원래 상태에서 step한 결과와 다름";
    }
  } catch (e) {
    return `encode/decode 중 오류: ${errorMessage(e)}`;
  }
  return undefined;
}

/**
 * 한 무대형 step은 넘겨받은 rng를 쓰지 않는다: 브라우저는 서버의 rng 상태를 모르고 같은 step으로 판 전체를 미리 계산한다 (ADR-24).
 * 난수가 필요하면 시드를 상태에 담는다 (예: 무대 배치 시드)
 */
function checkStepIgnoresRng<Cfg, State, Input>(
  rules: RealtimeRules<Cfg, State, Input>,
  run: SimResult<State>,
  dtMs: number,
): string | undefined {
  try {
    const inputs = run.mid.inputs as InputFrame<Input>;
    const a = rules.step(run.mid.state, inputs, dtMs, createRng(1));
    const b = rules.step(run.mid.state, inputs, dtMs, createRng(987654321));
    if (JSON.stringify(rules.encode(a)) !== JSON.stringify(rules.encode(b))) {
      return "rng가 다르면 step 결과가 다름 (한 무대형 step은 rng를 쓰지 않는다, 시드는 상태에 담는다)";
    }
  } catch (e) {
    return `step 중 오류: ${errorMessage(e)}`;
  }
  return undefined;
}

/**
 * 한 무대형 step은 받은 상태를 바꾸지 않고 새 상태를 돌려준다: 서버는 지난 상태를 그대로 들고 있다가 되감기 판정에 쓰고(M4-22),
 * 브라우저도 받은 스냅샷을 과거 상태로 그리며 그 위에서 예측한다
 */
function checkStepPure<Cfg, State, Input>(
  rules: RealtimeRules<Cfg, State, Input>,
  run: SimResult<State>,
  dtMs: number,
): string | undefined {
  try {
    const state = rules.decode(JSON.parse(JSON.stringify(rules.encode(run.mid.state))));
    const before = JSON.stringify(rules.encode(state));
    rules.step(state, run.mid.inputs as InputFrame<Input>, dtMs, createRng(1));
    if (JSON.stringify(rules.encode(state)) !== before) {
      return "step이 받은 상태를 바꿈 (새 상태를 만들어 돌려준다 — 서버가 지난 상태로 되감기 판정을 한다)";
    }
  } catch (e) {
    return `step 중 오류: ${errorMessage(e)}`;
  }
  return undefined;
}

function checkRanking<Cfg, State, Input>(
  rules: RealtimeRules<Cfg, State, Input>,
  state: State,
  players: PlayerSlot[],
): string | undefined {
  let ranking;
  try {
    ranking = rules.ranking(state);
  } catch (e) {
    return `ranking() 오류: ${errorMessage(e)}`;
  }
  const ids = ranking.map((r) => r.playerId).sort();
  const expected = players.map((p) => p.id).sort();
  if (JSON.stringify(ids) !== JSON.stringify(expected)) {
    return `ranking에 참가자가 정확히 한 번씩 있어야 함 (받음: ${ids.join(",")})`;
  }
  const badRank = ranking.find((r) => !Number.isInteger(r.rank) || r.rank < 1);
  if (badRank) return `rank는 1 이상 정수 (${badRank.playerId}: ${badRank.rank})`;
  if (ranking.some((r) => !Number.isFinite(r.value))) return "value는 유한한 수";
  return undefined;
}

// ── 각자 진행형 ──────────────────────────────────────

export interface LaneContractOptions<Input> {
  /** 무작위 입력 생성기. 없으면 manifest.input.actions로 StandardInput을 만든다 */
  randomInput?: (rng: Rng) => Input;
  /** 걸음 수. 기본: durationSec × tickRate (최대 2000) */
  steps?: number;
}

/**
 * 각자 진행형 계약 (ADR-31): 매니페스트, 난이도별 world 결정성·금지 API, 자리마다 start,
 * 같은 입력열 → 같은 몸(결정성), 몸 encode → decode 왕복 뒤 이어 가도 같음, step이 받은 몸을 바꾸지 않음,
 * 이상한 입력(null·문자열 등)에 던지지 않음, ranking에 참가자가 한 번씩·rank는 1 이상.
 * 공유 사건(emit·apply, SPEC M5-50)이 있으면: 둘 다 있는지, 이상한 사건에 던지지 않는지, apply가 받은 world를 바꾸지 않는지,
 * 내 걸음이 낸 사건을 world에 반영하며 진행해도 같은 입력열 → 같은 몸·같은 사건인지.
 * 닿음 판정(touch, SPEC M5-104)이 있으면: apply도 있는지, 같은 두 몸 → 같은 사건인지, 받은 world·몸을 바꾸지 않는지,
 * 이상한 몸에 던지지 않는지(touchLaneEvent가 막지만 서버 로그가 남지 않게)
 */
export function checkLaneContract<Cfg, World, Body, Input>(
  manifest: GameManifest,
  rules: LaneRules<Cfg, World, Body, Input>,
  options: LaneContractOptions<Input> = {},
): ContractIssue[] {
  const issues = checkManifest(manifest);
  if (manifest.kind !== "lane") {
    issues.push({ check: "manifest", message: `kind가 lane이 아님 (${manifest.kind})` });
  }
  if ((rules.emit === undefined) !== (rules.apply === undefined)) {
    issues.push({
      check: "events",
      message: "emit·apply는 둘 다 두거나 둘 다 두지 않는다 (하나만 있으면 사건이 무시된다)",
    });
  }
  if (rules.touch !== undefined && rules.apply === undefined) {
    issues.push({
      check: "events",
      message: "touch는 apply가 있어야 쓴다 (닿음 사건을 무대에 반영할 곳이 없다)",
    });
  }
  if (issues.length > 0) return issues;
  const hasEvents = rules.emit !== undefined;
  const timing = laneTiming(manifest);

  const tickRate = manifest.tickRate ?? DEFAULT_TICK_RATE;
  const dtMs = 1000 / tickRate;
  const steps = options.steps ?? Math.min(manifest.durationSec * tickRate, MAX_STEPS);
  const randomInput =
    options.randomInput ??
    ((rng: Rng) => randomStandardInput(rng, manifest.input.actions) as Input);
  const encode = (b: Body) => JSON.stringify(rules.encode(b));

  for (const difficulty of manifest.difficulties) {
    const label = `난이도 ${difficulty}`;
    const cfg = guard(issues, "config", `config("${difficulty}")`, () => rules.config(difficulty));
    if (cfg === FAILED) continue;

    const players = slots(manifest.players.max);
    const participants = laneParticipants(players.map((p) => p.id));
    const worlds = guard(issues, "generate", `${label}: world`, () => [
      rules.world(createRng(SEED), cfg, participants),
      rules.world(createRng(SEED), cfg, participants),
    ]);
    if (worlds === FAILED) continue;
    const [world, again] = worlds as [World, World];
    if (JSON.stringify(world) !== JSON.stringify(again)) {
      issues.push({ check: "determinism", message: `${label}: 같은 시드인데 다른 world가 생성됨` });
      continue;
    }

    const bodies = guard(issues, "init", `${label}: start`, () =>
      players.map((p) => rules.start(world, p, cfg)),
    );
    if (bodies === FAILED) continue;

    // 이상한 입력에도 던지지 않는다 (클라이언트가 보낸 값)
    const weird = guard(issues, "score", `${label}: 이상한 입력으로 step`, () => {
      for (const bad of BAD_ANSWERS) rules.step(world, bodies[0]!, bad as Input, dtMs);
      return true;
    });
    if (weird === FAILED) continue;

    // 공유 사건: 모양이 이상한 사건(서버를 거쳐 왔어도 믿지 않는다)에 던지지 않는다
    if (hasEvents) {
      const weirdEvent = guard(issues, "events", `${label}: 이상한 사건으로 apply`, () => {
        for (const bad of BAD_ANSWERS) rules.apply!(world, bad);
        return true;
      });
      if (weirdEvent === FAILED) continue;
    }

    // 닿음 판정: 시작 몸끼리(같은 걸음 0) 두 번 → 같은 사건, 받은 world·몸을 바꾸지 않는다, 이상한 몸에 던지지 않는다
    if (rules.touch !== undefined && bodies.length > 1) {
      const before = JSON.stringify([world, bodies]);
      const judge = (target: unknown) =>
        JSON.stringify(
          touchLaneEvent(
            rules,
            world,
            { id: players[0]!.id, body: bodies[0]!, step: 0 },
            { id: players[1]!.id, body: target as Body, step: 0 },
            1 + timing.aheadSteps,
            timing,
          ) ?? null,
        );
      if (judge(bodies[1]) !== judge(bodies[1])) {
        issues.push({
          check: "determinism",
          message: `${label}: 같은 두 몸인데 touch 결과가 다름`,
        });
        continue;
      }
      if (JSON.stringify([world, bodies]) !== before) {
        issues.push({ check: "events", message: `${label}: touch가 받은 world나 몸을 바꿈` });
        continue;
      }
      const weirdTouch = guard(issues, "events", `${label}: 이상한 몸으로 touch`, () => {
        for (const bad of BAD_ANSWERS) {
          rules.touch!(
            world,
            { id: players[0]!.id, body: bodies[0]! },
            { id: players[1]!.id, body: bad as Body },
            1,
          );
        }
        return true;
      });
      if (weirdTouch === FAILED) continue;
    }

    // 같은 입력열로 두 번 → 걸음마다 같은 몸 (공유 사건이 있으면 내 걸음이 낸 사건을 world에 바로 반영하며 진행한다)
    let applyMutated = false;
    const run = () => {
      const inputRng = createRng(INPUT_SEED);
      let w = world;
      let body: Body = bodies[0] as Body;
      const trace = [encode(body)];
      let mid: { world: World; body: Body; input: Input; next: string } | undefined;
      for (let i = 0; i < steps && !rules.finished(w, body); i++) {
        const input = randomInput(inputRng);
        const before = body;
        body = rules.step(w, body, input, dtMs);
        trace.push(encode(body));
        if (i === Math.floor(steps / 2) || mid === undefined) {
          mid = { world: w, body: before, input, next: trace.at(-1)! };
        }
        const e = emitLaneEvent(rules, w, before, body, i + 1 + timing.aheadSteps + 1);
        if (e !== undefined) {
          const was = JSON.stringify(w);
          const next = rules.apply!(w, e);
          if (JSON.stringify(w) !== was) applyMutated = true;
          w = next;
          trace.push(`event ${JSON.stringify(e)} → ${JSON.stringify(w)}`);
        }
      }
      return { body, trace, mid: mid! };
    };
    const a = guard(issues, "init", `${label}: step`, run);
    const b = guard(issues, "init", `${label}: step`, run);
    if (a === FAILED || b === FAILED) continue;
    if (applyMutated) {
      issues.push({
        check: "events",
        message: `${label}: apply가 받은 world를 바꿈 (새 world를 만들어 돌려준다 — 브라우저가 시드 world에서 다시 쌓는다)`,
      });
      continue;
    }
    const diverged = a.trace.findIndex((t, i) => t !== b.trace[i]);
    if (diverged !== -1) {
      issues.push({
        check: "determinism",
        message: `${label}: 같은 입력열인데 ${diverged}번째 걸음 몸(또는 사건)이 다름`,
      });
      continue;
    }

    if (a.mid) {
      try {
        const encoded = encode(a.mid.body);
        const decoded = rules.decode(JSON.parse(encoded));
        if (encode(decoded) !== encoded) {
          issues.push({
            check: "roundtrip",
            message: `${label}: encode → decode → encode 결과가 다름`,
          });
        } else {
          const before = encode(decoded);
          const next = rules.step(a.mid.world, decoded, a.mid.input, dtMs);
          if (encode(decoded) !== before) {
            issues.push({
              check: "step-pure",
              message: `${label}: step이 받은 몸을 바꿈 (새 몸을 만들어 돌려준다 — 서버가 받은 몸 위에서 예측한다)`,
            });
          } else if (encode(next) !== a.mid.next) {
            issues.push({
              check: "roundtrip",
              message: `${label}: decode한 몸에서 step한 결과가 원래 몸에서 step한 결과와 다름`,
            });
          }
        }
      } catch (e) {
        issues.push({
          check: "roundtrip",
          message: `${label}: encode/decode 중 오류: ${errorMessage(e)}`,
        });
      }
    }

    // 순위: 절반은 끝낸 것으로, 절반은 못 끝낸 것으로
    let ranking: RankEntry[];
    try {
      ranking = rules.ranking(
        players.map((p, i) => ({
          playerId: p.id,
          body: bodies[i]!,
          ...(i % 2 === 0 ? { finishedStep: 100 + i } : {}),
        })),
        cfg,
      );
    } catch (e) {
      issues.push({ check: "ranking", message: `${label}: ranking() 오류: ${errorMessage(e)}` });
      continue;
    }
    const ids = ranking.map((r) => r.playerId).sort();
    const expected = players.map((p) => p.id).sort();
    if (JSON.stringify(ids) !== JSON.stringify(expected)) {
      issues.push({
        check: "ranking",
        message: `${label}: ranking에 참가자가 정확히 한 번씩 있어야 함 (받음: ${ids.join(",")})`,
      });
    } else if (ranking.some((r) => !Number.isInteger(r.rank) || r.rank < 1)) {
      issues.push({ check: "ranking", message: `${label}: rank는 1 이상 정수` });
    } else if (ranking.some((r) => !Number.isFinite(r.value))) {
      issues.push({ check: "ranking", message: `${label}: value는 유한한 수` });
    }
  }
  return issues;
}

// ── 문제열형 ────────────────────────────────────────────────

export interface ParallelContractOptions<Puzzle, Answer> {
  /** 정답 생성기. 주면 check(puzzle, 정답) === true 를 확인한다 */
  solve?: (puzzle: Puzzle) => Answer;
  /** 난이도마다 만들어 볼 문제 수 (기본 20) */
  puzzles?: number;
}

export function checkParallelContract<Cfg, Puzzle, Answer>(
  manifest: GameManifest,
  rules: ParallelRules<Cfg, Puzzle, Answer>,
  options: ParallelContractOptions<Puzzle, Answer> = {},
): ContractIssue[] {
  const issues = checkManifest(manifest);
  if (manifest.kind !== "parallel") {
    issues.push({ check: "manifest", message: `kind가 parallel이 아님 (${manifest.kind})` });
  }
  if (issues.length > 0) return issues;
  const count = options.puzzles ?? 20;

  for (const difficulty of manifest.difficulties) {
    const cfg = guard(issues, "config", `config("${difficulty}")`, () => rules.config(difficulty));
    if (cfg === FAILED) continue;

    const make = () => {
      const rng = createRng(SEED);
      return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
    };
    let a: Puzzle[];
    let b: Puzzle[];
    try {
      a = withForbiddenApis(make);
      b = withForbiddenApis(make);
    } catch (e) {
      const check: ContractCheck = e instanceof ForbiddenApiError ? "forbidden-api" : "generate";
      issues.push({ check, message: `난이도 ${difficulty}: ${errorMessage(e)}` });
      continue;
    }
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      issues.push({
        check: "determinism",
        message: `난이도 ${difficulty}: 같은 시드인데 다른 문제가 생성됨`,
      });
      continue;
    }

    if (options.solve) {
      const wrong = a.findIndex((p) => !rules.check(p, options.solve!(p)));
      if (wrong !== -1) {
        issues.push({
          check: "generate",
          message: `난이도 ${difficulty}: ${wrong}번 문제의 정답을 check가 오답 처리`,
        });
      }
    }

    const empty = guard(issues, "score", `난이도 ${difficulty}: score([])`, () =>
      rules.score([], cfg),
    );
    if (empty !== FAILED && !Number.isFinite(empty)) {
      issues.push({
        check: "score",
        message: `난이도 ${difficulty}: score([])가 유한한 수가 아님`,
      });
    }

    // 선택 훅: 클라이언트가 보낸 이상한 답에 던지지 않고 숫자 아니면 undefined를 낸다
    if (rules.value && a.length > 0) {
      for (const bad of BAD_ANSWERS) {
        const v = guard(issues, "score", `난이도 ${difficulty}: value(이상한 답)`, () =>
          rules.value!(a[0]!, bad),
        );
        if (v !== FAILED && v !== undefined && !Number.isFinite(v)) {
          issues.push({
            check: "score",
            message: `난이도 ${difficulty}: value가 유한한 수도 undefined도 아님 (${String(v)})`,
          });
        }
      }
    }
    if (rules.record) {
      const r = guard(issues, "score", `난이도 ${difficulty}: record([])`, () =>
        rules.record!([], cfg),
      );
      if (r !== FAILED && r !== undefined && !Number.isFinite(r)) {
        issues.push({
          check: "score",
          message: `난이도 ${difficulty}: record([])가 유한한 수도 undefined도 아님`,
        });
      }
    }
    if (rules.eliminated) {
      const e = guard(issues, "score", `난이도 ${difficulty}: eliminated([])`, () =>
        rules.eliminated!([], cfg),
      );
      if (e !== FAILED && typeof e !== "boolean") {
        issues.push({
          check: "score",
          message: `난이도 ${difficulty}: eliminated([])가 boolean이 아님`,
        });
      }
    }
  }
  return issues;
}

// ── 판형 ───────────────────────────────────────────

export interface BoardContractOptions<Board> {
  /** 판에 맞는 수 하나를 만든다 (선택·제출 등). 주면 무작위 수열을 두어 보고 result를 확인한다 */
  randomMove?: (board: Board, rng: Rng) => unknown;
  /** 두어 볼 수의 개수 (기본 30) */
  moves?: number;
}

/**
 * 판형 계약 (ADR-21): 매니페스트, 난이도별 board 결정성·금지 API(인원 1명·최대 인원), 이상한 수에 던지지 않음,
 * play가 JSON으로 왕복해도 같음(DO Storage에 그대로 저장), result가 유한한 수, settle(있으면)이 결정적이고 참가자마다 유한한 결과 (SPEC M5-61).
 * 공유 판(shared·share, SPEC M5-85)이 있으면: 둘 다 있는지, JSON 값인지, share가 받은 판을 바꾸지 않고 결정적인지, 이상한 수에 던지지 않는지
 */
export function checkBoardContract<Cfg, Board, Play, Shared = unknown>(
  manifest: GameManifest,
  rules: BoardRules<Cfg, Board, Play, Shared>,
  options: BoardContractOptions<Board> = {},
): ContractIssue[] {
  const issues = checkManifest(manifest);
  if (manifest.kind !== "board") {
    issues.push({ check: "manifest", message: `kind가 board가 아님 (${manifest.kind})` });
  }
  // allDoneEndSec는 "끝났다"를 알려 주는 done 훅이 있어야 뜻이 있다 (SPEC M5-69)
  if (manifest.allDoneEndSec !== undefined && !rules.done) {
    issues.push({ check: "manifest", message: "allDoneEndSec가 있으면 done 훅이 필요함" });
  }
  // 공유 판 훅은 짝이다: 처음 판만 있거나 반영만 있으면 서버와 브라우저가 판을 맞출 수 없다 (SPEC M5-85)
  if ((typeof rules.shared === "function") !== (typeof rules.share === "function")) {
    issues.push({ check: "manifest", message: "shared와 share는 둘 다 두거나 둘 다 두지 않음" });
  }
  if (issues.length > 0) return issues;
  const endMs = manifest.durationSec * 1000;

  for (const difficulty of manifest.difficulties) {
    const label = `난이도 ${difficulty}`;
    const cfg = guard(issues, "config", `config("${difficulty}")`, () => rules.config(difficulty));
    if (cfg === FAILED) continue;

    // 판은 경기 시작 인원도 받는다 (SPEC M5-85): 인원 경계(1명·최대)마다 같은 시드면 같은 판이어야 한다
    let a!: Board;
    let boardOk = true;
    for (const count of [manifest.players.max, 1]) {
      let x: Board;
      let y: Board;
      try {
        x = withForbiddenApis(() => rules.board(createRng(SEED), cfg, count));
        y = withForbiddenApis(() => rules.board(createRng(SEED), cfg, count));
      } catch (e) {
        const check: ContractCheck = e instanceof ForbiddenApiError ? "forbidden-api" : "generate";
        issues.push({ check, message: `${label}: board(${count}명): ${errorMessage(e)}` });
        boardOk = false;
        break;
      }
      if (JSON.stringify(x) !== JSON.stringify(y)) {
        issues.push({
          check: "determinism",
          message: `${label}: 같은 시드·인원(${count}명)인데 다른 판이 생성됨`,
        });
        boardOk = false;
        break;
      }
      if (count === manifest.players.max) a = x;
    }
    if (!boardOk) continue;

    const play = guard(issues, "init", `${label}: start`, () => rules.start(a, cfg));
    if (play === FAILED) continue;
    if (!isJsonValue(play)) {
      issues.push({ check: "roundtrip", message: `${label}: start의 play가 JSON 값이 아님` });
      continue;
    }

    // 수열: 이상한 수 몇 개 + (주면) 판에 맞는 무작위 수. 시각은 0부터 제한시간까지 고르게
    const rng = createRng(INPUT_SEED);
    const count = options.moves ?? 30;
    const seq: unknown[] = [...BAD_ANSWERS, -1, 9999, { cards: "x" }];
    if (options.randomMove) {
      for (let i = 0; i < count; i++) seq.push(options.randomMove(a, rng));
    }
    let p: Play = play;
    const ok = guard(issues, "score", `${label}: move`, () => {
      seq.forEach((m, i) => {
        const next = rules.move(a, p, m, Math.round((endMs * i) / seq.length), cfg);
        if (!isJsonValue(next)) throw new Error(`${i}번째 수 뒤 play가 JSON 값이 아님`);
        p = JSON.parse(JSON.stringify(next)) as Play;
      });
      return true;
    });
    if (ok === FAILED) continue;

    // 선택 훅 done (SPEC M5-69): 불리언이고, 같은 play면 같은 답. 시작 play는 아직 끝나지 않았다
    if (rules.done) {
      const done = rules.done.bind(rules);
      for (const [name, target] of [
        ["start", play],
        ["수를 둔 뒤", p],
      ] as const) {
        const d1 = guard(issues, "score", `${label}: done(${name})`, () =>
          withForbiddenApis(() => done(a, target, cfg)),
        );
        const d2 =
          d1 === FAILED
            ? FAILED
            : guard(issues, "score", `${label}: done(${name})`, () => done(a, target, cfg));
        if (d1 === FAILED || d2 === FAILED) continue;
        if (typeof d1 !== "boolean") {
          issues.push({ check: "score", message: `${label}: done(${name})가 불리언이 아님` });
        } else if (d1 !== d2) {
          issues.push({ check: "determinism", message: `${label}: 같은 play인데 done이 다름` });
        } else if (name === "start" && d1) {
          issues.push({ check: "score", message: `${label}: 시작 play가 이미 done` });
        }
      }
    }

    for (const [name, target] of [
      ["start", play],
      ["수를 둔 뒤", p],
    ] as const) {
      const r = guard(issues, "score", `${label}: result(${name})`, () =>
        rules.result(a, target, cfg, endMs),
      );
      if (r === FAILED) continue;
      if (!Number.isFinite(r.value) || (r.atMs !== undefined && !Number.isFinite(r.atMs))) {
        issues.push({
          check: "score",
          message: `${label}: result(${name})가 유한한 수가 아님 (${JSON.stringify(r)})`,
        });
      }
    }

    // 선택 훅 shared·share (SPEC M5-85): JSON 값, 받은 판을 바꾸지 않음, 같은 수열이면 같은 판, 이상한 수에 던지지 않음
    let finalShared: Shared | undefined;
    if (rules.shared && rules.share) {
      const share = rules.share.bind(rules);
      const first = guard(issues, "init", `${label}: shared`, () =>
        withForbiddenApis(() => rules.shared!(a, cfg)),
      );
      if (first === FAILED) continue;
      if (!isJsonValue(first)) {
        issues.push({ check: "roundtrip", message: `${label}: shared가 JSON 값이 아님` });
        continue;
      }
      const run = () => {
        let sh = first;
        seq.forEach((m, i) => {
          const before = JSON.stringify(sh);
          const who = { id: `p${i % 3}`, index: i % 3 };
          const next = withForbiddenApis(() =>
            share(a, sh, who, m, Math.round((endMs * i) / seq.length), cfg),
          );
          if (JSON.stringify(sh) !== before) throw new Error(`${i}번째 수가 받은 공유 판을 바꿈`);
          if (!isJsonValue(next)) throw new Error(`${i}번째 수 뒤 공유 판이 JSON 값이 아님`);
          sh = JSON.parse(JSON.stringify(next)) as Shared;
        });
        return sh;
      };
      const s1 = guard(issues, "score", `${label}: share`, run);
      if (s1 === FAILED) continue;
      const s2 = guard(issues, "score", `${label}: share`, run);
      if (s2 === FAILED) continue;
      if (JSON.stringify(s1) !== JSON.stringify(s2)) {
        issues.push({ check: "determinism", message: `${label}: 같은 수열인데 공유 판이 다름` });
        continue;
      }
      finalShared = s1;
    }

    // 선택 훅 settle (SPEC M5-61): 참가자 셋(수 없음·수 둔 사람 둘)을 한꺼번에 넘긴다.
    // 같은 입력이면 같은 결과, 참가자마다 유한한 결과가 있어야 한다
    if (rules.settle) {
      const settle = rules.settle.bind(rules);
      const plays: Record<string, Play> = { p0: play, p1: p, p2: p };
      const once = () => settle(a, plays, cfg, endMs, finalShared);
      const r1 = guard(issues, "score", `${label}: settle`, once);
      const r2 = r1 === FAILED ? FAILED : guard(issues, "score", `${label}: settle`, once);
      if (r1 === FAILED || r2 === FAILED) continue;
      if (JSON.stringify(r1) !== JSON.stringify(r2)) {
        issues.push({
          check: "determinism",
          message: `${label}: 같은 play인데 settle 결과가 다름`,
        });
      }
      for (const id of Object.keys(plays)) {
        const r = r1[id];
        if (!r || !Number.isFinite(r.value) || (r.atMs !== undefined && !Number.isFinite(r.atMs))) {
          issues.push({
            check: "score",
            message: `${label}: settle 결과의 ${id}가 없거나 유한한 수가 아님 (${JSON.stringify(r)})`,
          });
        }
      }
    }
  }
  return issues;
}

// ── 도우미 ─────────────────────────────────────────────

/**
 * JSON으로 왕복해도 그대로인 값인지: null·문자열·불리언·유한한 수, 그 배열, 평범한 객체(undefined 값 없음).
 * Date·Map·NaN·Infinity·undefined 필드는 저장 뒤 모양이 바뀐다
 */
function isJsonValue(v: unknown): boolean {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isJsonValue);
  if (typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(v as Record<string, unknown>).every(
    (x) => x !== undefined && isJsonValue(x),
  );
}

/** value 훅에 넣어 볼 이상한 답 (클라이언트가 보낸 값은 모양을 믿을 수 없다) */
const BAD_ANSWERS: readonly unknown[] = [undefined, null, "10", Number.NaN, Infinity, {}, [1]];

const FAILED = Symbol("failed");

function guard<T>(
  issues: ContractIssue[],
  check: ContractCheck,
  label: string,
  fn: () => T,
): T | typeof FAILED {
  try {
    return withForbiddenApis(fn);
  } catch (e) {
    const c: ContractCheck = e instanceof ForbiddenApiError ? "forbidden-api" : check;
    issues.push({ check: c, message: `${label}: ${errorMessage(e)}` });
    return FAILED;
  }
}

function slots(count: number): PlayerSlot[] {
  return Array.from({ length: count }, (_, i) => ({ id: `p${i}`, index: i }));
}

function randomStandardInput(rng: Rng, actions: readonly string[]): StandardInput {
  const input: StandardInput = {};
  if (actions.includes("move")) {
    input.move = { x: rng.int(-1, 1), y: rng.int(-1, 1) };
  }
  if (actions.includes("action1")) input.action1 = rng.next() < 0.3;
  if (actions.includes("action2")) input.action2 = rng.next() < 0.3;
  if (actions.includes("number")) input.number = rng.int(0, 99);
  if (actions.includes("run")) input.run = rng.next() < 0.5;
  return input;
}

class ForbiddenApiError extends Error {}

/** 규칙 실행 중 Math.random·Date.now·crypto.getRandomValues 호출을 오류로 만든다 */
function withForbiddenApis<T>(fn: () => T): T {
  const origRandom = Math.random;
  const origNow = Date.now;
  type CryptoLike = { getRandomValues?: (array: never) => unknown };
  const c = (globalThis as { crypto?: CryptoLike }).crypto;
  const origGetRandomValues = c?.getRandomValues;
  const forbid = (name: string) => () => {
    throw new ForbiddenApiError(`규칙에서 ${name} 호출 (시드 Rng·dtMs만 써야 함)`);
  };
  Math.random = forbid("Math.random");
  Date.now = forbid("Date.now");
  if (c && origGetRandomValues) {
    c.getRandomValues = forbid("crypto.getRandomValues");
  }
  try {
    return fn();
  } finally {
    Math.random = origRandom;
    Date.now = origNow;
    if (c && origGetRandomValues) c.getRandomValues = origGetRandomValues;
  }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
