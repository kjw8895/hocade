// 게임 계약 테스트 하네스 (ARCHITECTURE §5.6). 테스트 러너에 의존하지 않는 순수 검사이고,
// 각 게임 테스트에서 `expect(checkRealtimeContract(...)).toEqual([])`처럼 쓴다.
// 테스트 전용이라 index.ts에서 내보내지 않는다 (`@hocade/shared/testing`으로 import).
import type {
  GameManifest,
  InputFrame,
  ParallelRules,
  PlayerSlot,
  RealtimeRules,
  StandardInput,
} from "./game";
import { createRng, type Rng } from "./rng";

export type ContractCheck =
  | "manifest"
  | "config"
  | "init"
  | "forbidden-api"
  | "determinism"
  | "roundtrip"
  | "ranking"
  | "generate"
  | "score";

export interface ContractIssue {
  check: ContractCheck;
  message: string;
}

const MAX_ROOM = 12;
const SEED = 20261125;
const INPUT_SEED = 7;
const DEFAULT_TICK_RATE = 20;
const MAX_STEPS = 2000;

// ── 매니페스트 ─────────────────────────────────────────

export function checkManifest(manifest: GameManifest): ContractIssue[] {
  const issues: ContractIssue[] = [];
  const bad = (message: string) => issues.push({ check: "manifest", message });
  const { min, max } = manifest.players;

  if (!Number.isInteger(min) || !Number.isInteger(max)) bad("players.min·max는 정수");
  if (min < 1) bad(`players.min(${min}) < 1`);
  if (max > MAX_ROOM) bad(`players.max(${max}) > 방 최대 인원 ${MAX_ROOM}`);
  if (min > max) bad(`players.min(${min}) > players.max(${max})`);
  if (manifest.difficulties.length === 0) bad("difficulties가 비어 있음");
  if (!manifest.difficulties.includes(manifest.defaultDifficulty)) {
    bad(`defaultDifficulty(${manifest.defaultDifficulty})가 difficulties에 없음`);
  }
  if (!(manifest.durationSec > 0)) bad(`durationSec(${manifest.durationSec}) ≤ 0`);
  if (manifest.input.actions.length === 0) bad("input.actions가 비어 있음");
  if (manifest.tickRate !== undefined) {
    if (manifest.kind !== "realtime") bad("tickRate는 realtime 전용");
    else if (!(manifest.tickRate > 0)) bad(`tickRate(${manifest.tickRate}) ≤ 0`);
  }
  return issues;
}

// ── B형 ────────────────────────────────────────────────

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

// ── A형 ────────────────────────────────────────────────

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
  }
  return issues;
}

// ── 도우미 ─────────────────────────────────────────────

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
