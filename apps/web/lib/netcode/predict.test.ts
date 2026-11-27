// M4-3: 내가 보낸 입력 이력 (예측에 다시 적용할 거리)
import { describe, expect, it } from "vitest";
import { createInputLog, replayInput } from "./predict";
import type { RealtimeRules } from "@hocade/shared";

describe("입력 이력", () => {
  it("오래된 입력은 버리되 경계에 걸친 것 하나는 남긴다 (누른 채 이어지는 입력)", () => {
    const log = createInputLog();
    log.add(100, "a");
    log.add(200, "b");
    log.add(300, "c");
    log.prune(250);
    // 250 시점에 눌려 있던 것은 b이므로 b부터 남는다
    expect(log.entries().map((e) => e.input)).toEqual(["b", "c"]);
  });

  it("모두 오래됐으면 마지막 하나만 남긴다 (가만히 있는 동안 쌓이지 않는다)", () => {
    const log = createInputLog();
    log.add(100, "a");
    log.add(200, "b");
    log.prune(1000);
    expect(log.entries().map((e) => e.input)).toEqual(["b"]);
  });

  it("최대 개수를 넘으면 오래된 것부터 버린다", () => {
    const log = createInputLog(3);
    for (let i = 0; i < 10; i++) log.add(i, i);
    expect(log.entries().map((e) => e.input)).toEqual([7, 8, 9]);
  });
});

describe("replayInput", () => {
  /** 입력 x만큼 매 ms 움직이는 더미 */
  const rules = {
    predict: (state: unknown, _me: string, input: unknown, dtMs: number) =>
      (state as number) + (input as number) * dtMs,
  } as unknown as RealtimeRules;

  it("스냅샷 시각 이후의 입력만 다시 적용한다", () => {
    const log = createInputLog();
    log.add(1000, 1);
    // 1000~1100을 50ms씩: 100ms × 1
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1100, 50)).toBe(100);
  });

  it("한 틱보다 짧은 꼬리도 그만큼만 적용한다", () => {
    const log = createInputLog();
    log.add(1000, 1);
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1070, 50)).toBe(70);
  });

  it("입력이 바뀐 시점부터는 새 입력을 쓴다", () => {
    const log = createInputLog();
    log.add(1000, 1);
    log.add(1050, 0);
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1100, 50)).toBe(50);
  });

  it("스냅샷 이전의 입력은 그 시점에 눌려 있던 것으로 쓴다", () => {
    const log = createInputLog();
    log.add(900, 1);
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1050, 50)).toBe(50);
  });

  it("predict가 없으면 서버 상태 그대로", () => {
    const log = createInputLog();
    log.add(1000, 1);
    expect(replayInput({} as RealtimeRules, 7, "me", log.entries(), 1000, 1100, 50)).toBe(7);
  });

  it("되돌아갈 시간이 없으면 그대로", () => {
    const log = createInputLog();
    log.add(1000, 1);
    expect(replayInput(rules, 7, "me", log.entries(), 1100, 1100, 50)).toBe(7);
  });

  it("서버처럼 한 걸음은 그 걸음이 끝나기 직전의 입력으로 움직인다 (누른 직후 늦거나 뗀 직후 앞서지 않게)", () => {
    const log = createInputLog();
    log.add(1020, 1); // 틱 중간에 누름: 서버는 1050 틱에서 이 입력으로 한 틱(50ms)을 통째로 움직인다
    log.add(1060, 0); // 틱 중간에 뗌: 서버는 1100 틱에서 멈춘다
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1100, 50)).toBe(50);
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1050, 50)).toBe(50);
  });

  it("스냅샷 틱을 주면 입력에 적어 보낸 첫 틱으로 고른다 (보낸 뒤 틱 시각 추정이 바뀌어도 서버와 같게)", () => {
    const log = createInputLog();
    // 1040에 보냈지만 "12번 틱부터"라고 적었다 (보낼 때 추정으로는 11번 틱이 1050에 끝났다)
    log.add(1040, 1, 1, 12);
    // 스냅샷은 10번 틱(1000). 시각으로만 보면 11번 틱(1000~1050) 걸음에 들어가지만, 적어 보낸 대로 12번 틱부터
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1100, 50, 10)).toBe(50);
    // 틱을 주지 않으면 시각으로 고른다 (예전 방식)
    expect(replayInput(rules, 0, "me", log.entries(), 1000, 1100, 50)).toBe(100);
  });
});
