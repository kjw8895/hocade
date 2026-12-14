// M5-109: 달리기 규칙 (docs/GAMES.md "달리기", SPEC Q142)
import { createRng, laneParticipants, type LaneEntry } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, MAX_QUEUE, rules, type SprintBody } from "./rules";

const DT = 1000 / manifest.tickRate;
const cfg = CONFIGS.normal;
const world = rules.world(createRng(1), cfg, ["p0"]);
const fresh = () => rules.start(world, { id: "p0", index: 0 });

/** 초당 rate회 누른다 (입력은 누른 횟수). 도착하거나 maxSteps까지 걸음 수를 센다 */
function run(rate: number, maxSteps = 30 * manifest.tickRate) {
  let b = fresh();
  const every = manifest.tickRate / rate;
  let next = 0;
  let taps = 0;
  for (let s = 1; s <= maxSteps; s++) {
    if (s - 1 >= next) {
      next += every;
      taps += 1;
    }
    b = rules.step(world, b, { taps }, DT);
    if (rules.finished(world, b)) return { steps: s, body: b };
  }
  return { steps: undefined, body: b };
}

/** 걸음마다 준 횟수로 진행한 몸들 */
function steps(taps: readonly unknown[], from: SprintBody = fresh()): SprintBody[] {
  const out: SprintBody[] = [];
  let b = from;
  for (const t of taps)
    out.push((b = rules.step(world, b, t === undefined ? undefined : { taps: t }, DT)));
  return out;
}

describe("sprint 계약", () => {
  it("각자 진행형 계약 테스트를 통과한다", () => {
    expect(checkLaneContract(manifest, rules)).toEqual([]);
  });
});

describe("sprint 레일", () => {
  it("참가자 순서대로 레일 하나씩, 모두 출발선에서 멈춰 있다 (1·2·12명)", () => {
    for (const n of [1, 2, 12]) {
      const ids = laneParticipants(Array.from({ length: n }, (_, i) => `p${(i * 7) % n}x`));
      const w = rules.world(createRng(3), cfg, ids);
      const bodies = ids.map((id, i) => rules.start(w, { id, index: (i * 5) % 12 }));
      expect(bodies.map((b) => b.lane)).toEqual(ids.map((_, i) => i));
      expect(new Set(bodies.map((b) => b.lane)).size).toBe(n);
      for (const b of bodies) expect([b.x, b.v]).toEqual([0, 0]);
    }
  });

  it("참가자 목록에 없으면(미리보기) 자리 순서를 레일로", () => {
    const w = rules.world(createRng(3), cfg);
    expect(rules.start(w, { id: "zz", index: 4 }).lane).toBe(4);
  });

  it("같은 시드·참가자면 같은 무대", () => {
    expect(rules.world(createRng(7), cfg, ["a", "b"])).toEqual(
      rules.world(createRng(7), cfg, ["a", "b"]),
    );
  });
});

describe("sprint 연타", () => {
  it("누른 횟수가 늘면 accel만큼 빨라진다", () => {
    const [b] = steps([1]);
    expect(b!.v).toBeCloseTo(cfg.accel * (1 - cfg.decay * (DT / 1000)), 10);
    expect([b!.seen, b!.queue]).toEqual([1, 0]);
  });

  it("횟수가 그대로면(누르고만 있으면) 더 빨라지지 않는다", () => {
    const bs = steps([1, ...Array<number>(60).fill(1)]);
    expect(bs.at(-1)!.v).toBeLessThan(bs[0]!.v);
  });

  it("걸음 사이에 늘어난 만큼 줄에 쌓았다가 최소 간격마다 하나씩 쓴다 (프레임이 밀려도 누름이 사라지지 않는다)", () => {
    // 한 걸음에 2번이 한꺼번에 왔다: 지금 하나, 50ms(3걸음) 뒤에 하나
    const bs = steps([2, 2, 2, 2, 2]);
    const fast = bs.map((b, i) => (i === 0 ? true : b.v > bs[i - 1]!.v));
    expect(fast).toEqual([true, false, false, true, false]);
    expect(bs.at(-1)!.queue).toBe(0);
  });

  it(`줄은 ${MAX_QUEUE}개까지만 쌓는다 (큰 값을 보내도 덤으로 달리지 않는다)`, () => {
    const [b] = steps([1000]);
    // 하나는 바로 쓰고 나머지는 MAX_QUEUE에서 잘린 뒤 하나를 뺀 만큼
    expect([b!.seen, b!.queue]).toEqual([1000, MAX_QUEUE - 1]);
  });

  it("횟수가 줄면(씬을 새로 만든 재접속) 기준만 옮기고 그다음 늘어난 만큼 받는다", () => {
    const [, b] = steps([5, 0]);
    expect(b!.seen).toBe(0);
    const [c] = steps([1], { ...b!, gap: cfg.minGapMs, queue: 0 });
    expect([c!.seen, c!.queue]).toEqual([1, 0]);
    expect(c!.v).toBeGreaterThan(b!.v);
  });

  it("최소 간격 때문에 1초에 20번을 넘지 않는다 (걸음마다 횟수를 올려도)", () => {
    const bs = steps(Array.from({ length: manifest.tickRate }, (_, i) => i + 1));
    const accepted = bs.filter((b, i) => b.v > (i === 0 ? 0 : bs[i - 1]!.v)).length;
    expect(accepted).toBe(20);
  });

  it("최고 속도를 넘지 않는다", () => {
    const bs = steps(Array.from({ length: 600 }, (_, i) => i + 1));
    expect(Math.max(...bs.map((b) => b.v))).toBeLessThanOrEqual(cfg.maxSpeed);
    expect(bs.at(-1)!.v).toBeGreaterThan(cfg.maxSpeed * 0.8);
  });

  it("이상한 입력은 누르지 않은 것으로 (기준도 바꾸지 않는다)", () => {
    const b0 = { ...fresh(), seen: 3 };
    for (const bad of [
      null,
      undefined,
      1,
      "x",
      { taps: "4" },
      { taps: 4.5 },
      { taps: -1 },
      { taps: 1e9 },
      { taps: NaN },
    ]) {
      expect(rules.step(world, b0, bad, DT)).toEqual(b0);
    }
  });

  it("빨리 누를수록 빨리 도착한다: 초당 7회 약 14초, 10회 약 10초 (Q142)", () => {
    const r7 = run(7);
    const r10 = run(10);
    expect(r7.steps! * DT).toBeGreaterThan(12_500);
    expect(r7.steps! * DT).toBeLessThan(15_000);
    expect(r10.steps! * DT).toBeGreaterThan(9_000);
    expect(r10.steps! * DT).toBeLessThan(11_000);
  });

  it("초당 2회면 30초 안에 못 들어온다 (약 3회부터 들어온다)", () => {
    expect(run(2).steps).toBeUndefined();
    expect(run(3.5).steps).toBeDefined();
  });

  it("같은 입력이면 같은 몸 (결정적)", () => {
    expect(run(8).body).toEqual(run(8).body);
  });
});

describe("sprint 순위", () => {
  const body = (x: number): SprintBody => ({ ...fresh(), x });
  const entry = (playerId: string, x: number, finishedStep?: number): LaneEntry<SprintBody> =>
    finishedStep === undefined
      ? { playerId, body: body(x) }
      : { playerId, body: body(x), finishedStep };

  it("도착한 순(같은 걸음 공동), 그 뒤 못 들어온 사람은 간 거리 순(같은 거리 공동)", () => {
    const ranking = rules.ranking([
      entry("slow", 30),
      entry("b", 60, 700),
      entry("far", 45),
      entry("a", 60, 600),
      entry("c", 60, 700),
      entry("slow2", 30),
    ]);
    expect(ranking.map((e) => [e.playerId, e.rank])).toEqual([
      ["a", 1],
      ["b", 2],
      ["c", 2],
      ["far", 4],
      ["slow", 5],
      ["slow2", 5],
    ]);
    // 도착한 사람은 걸린 시간(ms), 못 들어온 사람은 기록 글 없음
    expect(ranking[0]).toEqual({ playerId: "a", rank: 1, value: 10_000 });
    expect(ranking[3]).toEqual({ playerId: "far", rank: 4, value: 0, noRecord: true });
  });

  it("아무도 못 들어오면 간 거리 순 1등부터", () => {
    expect(
      rules.ranking([entry("a", 10), entry("b", 20)]).map((e) => [e.playerId, e.rank]),
    ).toEqual([
      ["b", 1],
      ["a", 2],
    ]);
  });

  it("혼자 못 들어오면 1등이지만 기록 없음 (결과는 noRecordLabel)", () => {
    expect(rules.ranking([entry("solo", 12)])).toEqual([
      { playerId: "solo", rank: 1, value: 0, noRecord: true },
    ]);
  });
});

describe("sprint 스냅샷", () => {
  it("encode → decode 왕복이 같다", () => {
    const b = run(6, 200).body;
    expect(rules.decode(JSON.parse(JSON.stringify(rules.encode(b))))).toEqual(b);
  });

  it("모양이 이상하면 던진다", () => {
    expect(() => rules.decode({ index: 0, lane: 0, x: 1, v: 1, gap: 1 })).toThrow();
    expect(() => rules.decode(null)).toThrow();
  });
});
