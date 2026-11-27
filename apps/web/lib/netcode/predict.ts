// 내 캐릭터 예측 (ARCHITECTURE §7, M4-3, SPEC Q54, ADR-23).
// 서버 스냅샷은 왕복 시간 + 렌더 지연(100ms)만큼 과거다. 그대로 그리면 키를 눌러도 내 캐릭터가 늦게 움직인다.
// 그래서 브라우저는 틱마다 입력 하나를 만들어 번호(seq)를 붙여 보내고, 스냅샷의 ack(서버가 쓴 마지막 seq) 이후의
// 내 입력을 **한 틱씩 그대로** 다시 적용해 지금까지 끌어온다. 서버도 같은 입력을 같은 순서로 틱마다 하나씩 쓰므로
// 지연이 있어도 어긋나지 않는다. 무엇을 예측할지는 게임 규칙(rules.predict)이 정한다 — 여의봉은 내 몸의 이동·찌르기 시작까지 (SPEC Q54)
import type { RealtimeRules } from "@hocade/shared";

/** 틱 하나의 내 입력 */
export interface TickInput {
  seq: number;
  input: unknown;
}

/**
 * 서버 상태 위에 seq > ack인 내 입력을 순서대로 한 틱(stepMs)씩 다시 적용한다.
 * ack를 모르면(아직 하나도 안 쓰였으면) 모든 입력을 적용한다. rules.predict가 없으면 서버 상태 그대로
 */
export function replayUnacked(
  rules: RealtimeRules,
  state: unknown,
  me: string,
  inputs: readonly TickInput[],
  ack: number | undefined,
  stepMs: number,
): unknown {
  if (!rules.predict || !(stepMs > 0)) return state;
  let s = state;
  for (const e of inputs) {
    if (ack !== undefined && e.seq <= ack) continue;
    s = rules.predict(s, me, e.input, stepMs);
  }
  return s;
}

/**
 * 가만히 있는 입력인지: 움직임(move·dirs·keys)도 눌린 버튼(값이 true인 키)도 없다.
 * 가만히 있는 동안에는 입력을 만들지 않는다 — 서버는 입력이 없으면 제자리라 결과가 같고 메시지가 0이다
 */
export function isIdle(input: unknown): boolean {
  if (input === null || typeof input !== "object") return true;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (value === true) return false;
    if (key === "move") {
      const m = value as { x?: unknown; y?: unknown } | undefined;
      if ((typeof m?.x === "number" && m.x !== 0) || (typeof m?.y === "number" && m.y !== 0)) {
        return false;
      }
    }
    if (Array.isArray(value) && value.length > 0) return false;
  }
  return true;
}

/** 버튼(값이 boolean인 키) 중 지난 틱 이후 한 번이라도 눌린 것을 이번 틱 입력에 true로 담는다 (짧은 탭이 씹히지 않게) */
export function latchButtons(input: unknown, pressed: ReadonlySet<string>): unknown {
  if (pressed.size === 0 || input === null || typeof input !== "object") return input;
  return { ...(input as object), ...Object.fromEntries([...pressed].map((k) => [k, true])) };
}
