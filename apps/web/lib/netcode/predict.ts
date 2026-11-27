// 내 캐릭터 예측 (ARCHITECTURE §7, M4-3, SPEC Q54).
// 서버 스냅샷은 왕복 시간 + 렌더 지연(100ms)만큼 과거다. 그대로 그리면 키를 눌러도 내 캐릭터가 늦게 움직인다.
// 그래서 스냅샷을 씬에 넘기기 직전에 "그 스냅샷 이후 내가 보낸 입력"을 다시 적용해 지금까지 끌어온다.
// 무엇을 예측할지는 게임 규칙(rules.predict)이 정한다 — 여의봉은 이동만 (SPEC Q54)
import type { RealtimeRules } from "@hocade/shared";

/** 내가 보낸 입력 한 건. at은 보낸 시각 (서버 시각이 아니라 같은 시계면 된다) */
export interface SentInput {
  at: number;
  input: unknown;
  /** 보낸 메시지의 seq (서버 snap.ack와 견준다) */
  seq?: number;
  /** 이 입력이 적용돼야 하는 첫 틱 (보낼 때 정해 서버에도 보낸다). 스냅샷이 오기 전에 보냈으면 없다 */
  from?: number;
}

export interface InputLog {
  /** 입력을 보냈다 */
  add(at: number, input: unknown, seq?: number, from?: number): void;
  /** before 이전의 입력은 버린다 (이미 서버 스냅샷에 반영됨) */
  prune(before: number): void;
  entries(): readonly SentInput[];
  clear(): void;
}

export function createInputLog(maxEntries = 120): InputLog {
  let log: SentInput[] = [];
  return {
    add(at, input, seq, from) {
      log.push({
        at,
        input,
        ...(seq === undefined ? {} : { seq }),
        ...(from === undefined ? {} : { from }),
      });
      if (log.length > maxEntries) log = log.slice(-maxEntries);
    },
    prune(before) {
      // 경계에 걸친 입력 하나는 남긴다: 그 입력이 before 이후에도 눌린 채 이어지고 있기 때문
      const next = log.findIndex((e) => e.at >= before);
      log = next === -1 ? log.slice(-1) : log.slice(Math.max(0, next - 1));
    },
    entries: () => log,
    clear() {
      log = [];
    },
  };
}

/**
 * from(스냅샷이 만들어진 시각)부터 to까지 내 입력을 stepMs 단위로 다시 적용한다.
 * rules.predict가 없는 게임은 서버 상태를 그대로 쓴다 (예측 없음).
 *
 * 한 걸음에 쓰는 입력은 **그 걸음이 끝나기 직전에 눌려 있던 것**이다. 서버는 틱마다 그때까지 받은 마지막 입력으로
 * 한 틱을 통째로 움직이므로(room/realtimeRound.ts), 걸음 시작의 입력을 쓰면 누른 직후엔 한 틱 늦고
 * 뗀 직후엔 한 틱 앞서 나가 스냅샷이 올 때 덜컥 따라잡거나 되돌아간다
 */
export function replayInput(
  rules: RealtimeRules,
  state: unknown,
  me: string,
  log: readonly SentInput[],
  from: number,
  to: number,
  stepMs: number,
  /**
   * from 시각의 스냅샷 틱 번호. 주면 입력에 적어 보낸 첫 틱(SentInput.from)으로 걸음마다 입력을 고른다 —
   * 서버도 그 틱으로 적용하므로, 보낸 뒤 틱 시각 추정이 조금 바뀌어도 서버와 어긋나지 않는다 (ADR-22).
   * 첫 틱이 없는 입력(스냅샷을 받기 전에 보낸 것)은 시각으로 고른다
   */
  baseTick?: number,
): unknown {
  if (!rules.predict || !(stepMs > 0) || to <= from) return state;
  let s = state;
  /** step번째 걸음(그 걸음이 끝나는 시각 end)에 쓸 입력: 그 걸음이 끝나기 직전에 눌려 있던 마지막 입력 */
  const inputFor = (step: number, end: number): unknown => {
    let found: unknown;
    for (const e of log) {
      const applies =
        baseTick !== undefined && e.from !== undefined ? e.from <= baseTick + step : e.at < end;
      if (!applies) break;
      found = e.input;
    }
    return found;
  };
  // 남은 시간이 한 틱보다 짧으면 그만큼만 (움직임이 틱 간격에 묶이지 않게)
  let step = 0;
  for (let t = from; t < to; t += stepMs) {
    step += 1;
    const dt = Math.min(stepMs, to - t);
    const input = inputFor(step, t + dt);
    if (input === undefined) continue;
    s = rules.predict(s, me, input, dt);
  }
  return s;
}
