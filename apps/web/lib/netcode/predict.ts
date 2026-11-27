// 판 전체 예측 (ARCHITECTURE §7, M4-16, SPEC Q54, ADR-24).
// 서버 스냅샷은 (왕복 시간 + 서버 입력 줄)만큼 과거다. 그대로 그리면 키를 눌러도 내 캐릭터가 늦게 움직이고,
// 내 찌르기에 맞은 상대도 그만큼 늦게 밀려난다. 그래서 가장 최근 서버 상태에서 출발해 **서버와 같은 rules.step으로
// 판 전체를** 지금 시점까지 진행한다:
//   - 나: 서버가 아직 쓰지 않은(ack 이후) 내 입력을 한 틱씩 그대로. 서버도 같은 입력을 같은 순서로 틱마다 하나씩 쓴다 (ADR-23)
//   - 상대: 서버가 마지막으로 쓴 입력(snap.in)을 계속 누르고 있다고 본다. 바뀌면 다음 스냅샷에서 고쳐진다
//   - 입력이 없는 것(허수아비): 서버와 똑같이 맞는다
// B형 step은 넘겨받은 rng를 쓰지 않는다 (게임 계약, ARCHITECTURE §5.3) — 브라우저는 서버의 rng 상태를 모른다
import { createRng, type RealtimeRules } from "@hocade/shared";

/** 틱 하나의 내 입력 */
export interface TickInput {
  seq: number;
  input: unknown;
  /** 만든 브라우저 틱 번호 (서버가 몇 틱 뒤에 쓰는지 잴 때) */
  at: number;
}

/** step에 넘기는 rng. B형 step은 쓰지 않는다 (계약 테스트가 확인한다) */
const UNUSED_RNG = createRng(0);

/**
 * 서버 상태 위에서 판 전체를 ticks틱 진행한다. 내 입력(mine)이 ticks보다 적으면 모자란 틱은 내 입력 없음(제자리)이다:
 * - 움직이는 중(moving): 빈 틱을 내 입력 **앞**에 둔다. 서버는 내 입력이 가는 동안 입력 없이 진행하고, 그 뒤에 내 입력을 쓴다
 * - 멈춘 뒤: 빈 틱을 내 입력 **뒤**에 둔다. 서버는 남은 내 입력을 쓰고 그 뒤로는 입력 없이 진행한다
 * ticks가 내 입력 수보다 적으면 내 입력 수만큼 진행한다 (내 입력은 하나도 빼지 않는다)
 */
export function predictWorld(
  rules: RealtimeRules,
  state: unknown,
  held: Readonly<Record<string, unknown>>,
  me: string,
  mine: readonly unknown[],
  ticks: number,
  moving: boolean,
  stepMs: number,
): unknown {
  if (!(stepMs > 0)) return state;
  const pad = Math.max(0, ticks - mine.length);
  const idle = Array<undefined>(pad).fill(undefined);
  const seq: unknown[] = moving ? [...idle, ...mine] : [...mine, ...idle];
  const others: Record<string, unknown> = { ...held };
  delete others[me];
  let s = state;
  for (const input of seq) {
    s = rules.step(
      s,
      input === undefined ? others : { ...others, [me]: input },
      stepMs,
      UNUSED_RNG,
    );
  }
  return s;
}

/** 버튼(값이 boolean인 키) 중 지난 틱 이후 한 번이라도 눌린 것을 이번 틱 입력에 true로 담는다 (짧은 탭이 씹히지 않게) */
export function latchButtons(input: unknown, pressed: ReadonlySet<string>): unknown {
  if (pressed.size === 0 || input === null || typeof input !== "object") return input;
  return { ...(input as object), ...Object.fromEntries([...pressed].map((k) => [k, true])) };
}
