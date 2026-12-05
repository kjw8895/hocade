// M5-85: 게임 화면으로 바로 가는 메시지 자리. 재접속 직후 GameStage가 마운트되기 전에 온 공유 판을 잃지 않는다
import { describe, expect, it } from "vitest";
import { createStageSink, type StageMsg } from "./stageSink";

const board = (s: number): StageMsg => ({ t: "board", round: 1, s, ack: {} });
const snap = { t: "snap", tick: 1, at: 0, bodies: {}, ack: {} } as unknown as StageMsg;

describe("createStageSink", () => {
  it("꽂힌 함수로 바로 넘긴다", () => {
    const sink = createStageSink();
    const got: StageMsg[] = [];
    sink.listen((m) => got.push(m));
    sink.push(snap);
    sink.push(board(1));
    expect(got).toEqual([snap, board(1)]);
  });

  it("꽂기 전에 온 board는 마지막 것 하나만 꽂는 순간 넘기고, snap은 들고 있지 않는다", () => {
    const sink = createStageSink();
    sink.push(board(1));
    sink.push(board(2));
    sink.push(snap);
    const got: StageMsg[] = [];
    sink.listen((m) => got.push(m));
    expect(got).toEqual([board(2)]);
  });

  it("clear하면 들고 있던 board를 버리고, 그 뒤에 온 board는 다시 들고 있는다 (다음 경기 같은 라운드 번호)", () => {
    const sink = createStageSink();
    sink.push(board(1));
    sink.clear();
    const before: StageMsg[] = [];
    sink.listen((m) => before.push(m))();
    expect(before).toEqual([]);
    sink.push(board(2));
    const after: StageMsg[] = [];
    sink.listen((m) => after.push(m));
    expect(after).toEqual([board(2)]);
  });

  it("뗀 뒤에는 넘기지 않고, 다른 함수가 꽂혀 있으면 예전 함수의 떼기는 아무것도 하지 않는다", () => {
    const sink = createStageSink();
    const a: StageMsg[] = [];
    const b: StageMsg[] = [];
    const offA = sink.listen((m) => a.push(m));
    sink.listen((m) => b.push(m));
    offA();
    sink.push(board(3));
    expect(a).toEqual([]);
    expect(b).toEqual([board(3)]);
  });
});
