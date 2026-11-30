// 여의봉 화면 판단 (씬이 쓰는 순수 함수, M4-23). Phaser를 쓰지 않아 단위 테스트로 고정한다.
// 판정은 rules.ts가 한다 — 여기는 상태를 보고 "언제 어떤 연출을 낼지"만 정한다
import { type Body, DEFAULT_CONFIG as C } from "./rules";

/**
 * 맞은 시각(ms): 넉백 중이면 (상태 시각 − 스턴이 줄어든 만큼). 맞으면 stunMs가 다시 꽉 차고 틱마다 준다.
 * 맞은 틱을 건너뛰고 몇 틱 앞을 받아도(예측) 같은 시각이 나온다. 넉백 중이 아니면 undefined
 */
export function hitAt(b: Body, t: number): number | undefined {
  if (b.outAt !== null || b.knockMs === 0) return undefined;
  return t - (C.stunMs - b.stunMs);
}

/** 강한 넉백(달리기 찌르기)은 넉백 거리가 runKnockbackMul배라 넉백 속도로 구분한다 */
export function hitKind(b: Body): "normal" | "heavy" {
  const distance = Math.hypot(b.kvx, b.kvy) * C.knockbackMs;
  return distance > C.knockbackDistance * 1.01 ? "heavy" : "normal";
}

/**
 * 같은 명중으로 보는 시각 차이: 예측이 서버 스냅샷으로 고쳐지며 맞은 틱이 한두 틱 밀려도 효과를 두 번 내지 않는다.
 * 넉백 시간보다 짧은 간격으로 또 맞으면(두 사람이 거의 같이 찌름) 효과는 한 번이다
 */
export const SAME_HIT_MS = C.knockbackMs;

/**
 * 타격 정지를 최대 몇 ms 이어 가는가 (SPEC Q69 임시값). 상대를 그리는 과거 상태는 보통
 * (왕복 + 서버 줄 + 보간 지연) ≈ 0.15~0.3초 뒤에 명중을 보여 주므로 그 전에 끝난다.
 * 이보다 오래 안 오면 서버가 빗나감으로 판정했거나 연결이 늦은 것이라 흔들기를 멈춘다
 */
export const HITSTOP_MAX_MS = 400;

/** 타격 정지 중인 명중: 예측에서 맞은 시각(hitAt), 흔들기 시작한 화면 시각 */
export interface Hitstop {
  hit: number;
  since: number;
}

/** 스턴 중이면 맞은 시각. hitAt과 같은 식이지만 넉백이 끝난 뒤(스턴만 남음)에도 알아본다 */
function stunnedAt(b: Body, t: number): number | undefined {
  if (b.outAt !== null || b.stunMs === 0) return undefined;
  return t - (C.stunMs - b.stunMs);
}

const sameHit = (at: number | undefined, hit: number) =>
  at !== undefined && Math.abs(at - hit) < SAME_HIT_MS;

/**
 * 타격 정지(맞은 몸을 흔들어 넉백을 기다리는 연출)를 끝낼지 (M4-23, SPEC Q68).
 * 위치는 건드리지 않으므로 어느 쪽으로 끝나도 되돌아가는 움직임이 없다.
 * - 그린 몸에 이 명중이 나왔다: 과거 상태가 따라왔다 → 이제 서버 넉백이 그대로 보인다. 떨어졌어도 끝
 * - 예측에서 이 명중이 사라졌다: 서버가 빗나감으로 고쳤거나 다른 명중으로 바뀌었다
 * - HITSTOP_MAX_MS가 지났다
 * 예측으로 그리는 몸(나·허수아비)은 그린 몸 = 예측이라 바로 끝난다 — 기다릴 넉백이 없다
 */
export function hitstopOver(
  stop: Hitstop,
  now: number,
  predicted: { body: Body | undefined; t: number },
  drawn: { body: Body | undefined; t: number },
): boolean {
  if (now - stop.since >= HITSTOP_MAX_MS) return true;
  if (!drawn.body || drawn.body.outAt !== null) return true;
  if (sameHit(stunnedAt(drawn.body, drawn.t), stop.hit)) return true;
  return !predicted.body || !sameHit(stunnedAt(predicted.body, predicted.t), stop.hit);
}
