// 혼자 플레이용 로컬 루프 (M1-9). 브라우저 안에서 서버 역할을 한다:
// 틱마다 최신 입력으로 rules.step을 돌리고 스냅샷을 보낸다. 씬은 GameSceneContext.net으로만 만나므로
// 멀티(M4)에서 서버 연결로 바꿔도 씬 코드는 그대로다.
import type {
  GameManifest,
  GameSceneContext,
  PlayerSlot,
  RankEntry,
  RealtimeRules,
} from "@hocade/shared";
import { createRng } from "@hocade/shared";

export interface LocalLoop {
  net: GameSceneContext["net"];
  start(): void;
  stop(): void;
  /** 디버그·테스트용: 현재 상태 (decode 결과) */
  peek(): unknown;
}

export interface LocalLoopOptions<State, Input> {
  manifest: GameManifest;
  rules: RealtimeRules<unknown, State, Input>;
  players: PlayerSlot[];
  me: string;
  seed: number;
  onEnd(ranking: RankEntry[]): void;
}

export function createLocalLoop<State, Input>(opts: LocalLoopOptions<State, Input>): LocalLoop {
  const { manifest, rules, players, me } = opts;
  const rng = createRng(opts.seed);
  const cfg = rules.config(manifest.defaultDifficulty);
  const dtMs = 1000 / (manifest.tickRate ?? 20);
  let state = rules.init(players, rng, cfg);
  let elapsed = 0;
  let latest: Input | undefined;
  // 틱 사이에 눌렀다 뗀 버튼도 한 번은 눌린 것으로 본다 (ARCHITECTURE §7)
  const pressed = new Set<string>();
  let timer: ReturnType<typeof setInterval> | undefined;
  const listeners = new Set<(s: unknown) => void>();

  const broadcast = () => {
    const snap = rules.encode(state);
    for (const cb of listeners) cb(snap);
  };

  const tick = () => {
    const input = latest === undefined ? undefined : latchButtons(latest, pressed);
    pressed.clear();
    state = rules.step(state, input === undefined ? {} : { [me]: input }, dtMs, rng);
    elapsed += dtMs;
    broadcast();
    if (rules.isOver(state, elapsed)) {
      stop();
      opts.onEnd(rules.ranking(state));
    }
  };

  const stop = () => {
    if (timer !== undefined) clearInterval(timer);
    timer = undefined;
  };

  return {
    net: {
      send(input) {
        latest = input as Input;
        for (const key of BUTTONS) {
          if ((input as Record<string, unknown>)[key] === true) pressed.add(key);
        }
      },
      onSnapshot(cb) {
        listeners.add(cb);
        cb(rules.encode(state)); // 구독 즉시 현재 상태
        return () => listeners.delete(cb);
      },
    },
    start() {
      if (timer === undefined) timer = setInterval(tick, dtMs);
    },
    stop,
    peek: () => state,
  };
}

const BUTTONS = ["action1", "action2"] as const;

/** 마지막 입력에 "틱 사이에 한 번이라도 눌린 버튼"을 눌림으로 덧씌운다 */
function latchButtons<Input>(input: Input, pressed: ReadonlySet<string>): Input {
  if (pressed.size === 0) return input;
  const out = { ...(input as Record<string, unknown>) };
  for (const key of pressed) out[key] = true;
  return out as Input;
}
