// 예측 (ARCHITECTURE §7, M4-16·M4-21, SPEC Q54, ADR-26).
// 서버 스냅샷은 (왕복 시간 + 서버 입력 줄)만큼 과거다. 그대로 그리면 키를 눌러도 내 캐릭터가 늦게 움직인다.
// 그래서 가장 최근 서버 상태에서 출발해 **서버와 같은 rules.step으로** 지금 시점까지 진행한다:
//   - 나: 서버가 아직 쓰지 않은(ack 이후) 내 입력을 한 틱씩 그대로. 서버도 같은 입력을 같은 순서로 틱마다 하나씩 쓴다 (ADR-23)
//   - 입력이 없는 사물: 서버와 똑같이 맞는다
//   - 상대: 입력 없음(제자리)으로 둔다. 상대는 예측 상태가 아니라 과거 서버 상태로 그린다 (realtimeNet.ts) —
//     "마지막 입력을 계속 누른다"고 외삽하면 상대가 입력을 바꿀 때마다 튀었다 (ADR-24 → ADR-26)
//   - 되감기(M4-22, ADR-28): 서버처럼 사람마다 lag틱 과거 상태를 step의 views로 넘긴다. 내 lag는 그 틱 − 내 입력에 실은 view,
//     상대 lag는 스냅샷의 lag. 그래서 내 찌르기가 내 화면에서 맞으면 서버에서도 맞고, 상대 찌르기에 내가 맞는지도 서버와 같다
// 한 무대형 step은 넘겨받은 rng를 쓰지 않는다 (게임 계약, ARCHITECTURE §5.3) — 브라우저는 서버의 rng 상태를 모른다
import { createRng, rewindLag, type RealtimeRules } from "@hocade/shared";

/** 틱 하나의 내 입력 */
export interface TickInput {
  seq: number;
  input: unknown;
  /** 만든 브라우저 틱 번호 (서버가 몇 틱 뒤에 쓰는지 잴 때) */
  at: number;
  /** 만들 때 화면에 상대를 그리던 서버 틱 (되감기). 서버로 같이 보낸다. 아직 스냅샷이 없으면 undefined */
  view?: number;
}

/** 예측에서 서버처럼 되감기 위한 것 (M4-22) */
export interface Rewind {
  /** 예측 바탕(state)의 서버 틱 */
  baseTick: number;
  /** 스냅샷의 lag: 서버가 지금 사람마다 되감는 틱 수 (없으면 0) */
  lags: Readonly<Record<string, number>>;
  /** 받은 서버 상태 (틱 → decode된 상태). baseTick 이하만 묻는다. 없으면 undefined */
  at(tick: number): unknown;
}

/** step에 넘기는 rng. 한 무대형 step은 쓰지 않는다 (계약 테스트가 확인한다) */
const UNUSED_RNG = createRng(0);

/**
 * 서버 상태 위에서 판 전체를 ticks틱 진행한다. 내 입력(mine)이 ticks보다 적으면 모자란 틱은 내 입력 없음(제자리)이다:
 * - 움직이는 중(moving): 빈 틱을 내 입력 **앞**에 둔다. 서버는 내 입력이 가는 동안 입력 없이 진행하고, 그 뒤에 내 입력을 쓴다
 * - 멈춘 뒤: 빈 틱을 내 입력 **뒤**에 둔다. 서버는 남은 내 입력을 쓰고 그 뒤로는 입력 없이 진행한다
 * ticks가 내 입력 수보다 적으면 내 입력 수만큼 진행한다 (내 입력은 하나도 빼지 않는다)
 *
 * rewind가 있으면 틱마다 서버처럼 views를 만든다 (room/realtimeRound.ts views): 사람마다 (그 틱 − lag) 상태.
 * 내 lag는 서버와 같이 "그 틱까지 쓴 마지막 내 입력의 (쓴 틱 − view)"다 — 내 입력 앞의 빈 틱은 서버가 지금 쓰는 값(rewind.lags),
 * 뒤의 빈 틱은 마지막 내 입력의 값. 그 틱이 바탕보다 뒤면(서버 상태를 아직 못 받았으면) 이번 예측의 그 틱 상태를 쓴다
 */
export function predictWorld(
  rules: RealtimeRules,
  state: unknown,
  me: string,
  mine: readonly Pick<TickInput, "input" | "view">[],
  ticks: number,
  moving: boolean,
  stepMs: number,
  rewind?: Rewind,
): unknown {
  if (!(stepMs > 0)) return state;
  const pad = Math.max(0, ticks - mine.length);
  const idle = Array<undefined>(pad).fill(undefined);
  const seq = moving ? [...idle, ...mine] : [...mine, ...idle];
  const states: unknown[] = [state];
  let myLag = rewind?.lags[me] ?? 0;
  for (const [k, entry] of seq.entries()) {
    const tick = (rewind?.baseTick ?? 0) + k + 1;
    if (entry) myLag = rewindLag(tick, entry.view);
    const views = rewind ? viewsAt(rewind, tick, me, myLag, states) : undefined;
    const s = states.at(-1);
    states.push(rules.step(s, entry ? { [me]: entry.input } : {}, stepMs, UNUSED_RNG, views));
  }
  return states.at(-1);
}

/** 틱 tick 판정에 쓸 사람별 과거 상태 (서버 views와 같은 규칙). states[i] = 바탕 + i틱 예측 상태 */
function viewsAt(
  rewind: Rewind,
  tick: number,
  me: string,
  myLag: number,
  states: readonly unknown[],
): Record<string, unknown> {
  const views: Record<string, unknown> = {};
  const lags = { ...rewind.lags, [me]: myLag };
  for (const [id, lag] of Object.entries(lags)) {
    if (!(lag > 0)) continue;
    const t = tick - lag;
    const seen = t <= rewind.baseTick ? rewind.at(t) : states[t - rewind.baseTick];
    if (seen !== undefined) views[id] = seen;
  }
  return views;
}

/** 버튼(값이 boolean인 키) 중 지난 틱 이후 한 번이라도 눌린 것을 이번 틱 입력에 true로 담는다 (짧은 탭이 씹히지 않게) */
export function latchButtons(input: unknown, pressed: ReadonlySet<string>): unknown {
  if (pressed.size === 0 || input === null || typeof input !== "object") return input;
  return { ...(input as object), ...Object.fromEntries([...pressed].map((k) => [k, true])) };
}
