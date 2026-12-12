// 폭탄 돌리기 시제품 규칙 (SPEC M5-104, Q137). 폭탄 1개, 넘김, 한 번 터지면 끝, 꼴찌와 공동 1등,
// 받는 사람·남은 사람의 예측이 고쳐지지 않는 조건 (효과는 도착 걸음부터)
import { applyLaneEvents, createRng, laneTiming, touchLaneEvent } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  BOMB,
  CONFIGS,
  STEP_MS,
  TOUCH_DIST,
  holdingAt,
  rules,
  type BombPassBody,
  type BombPassWorld,
} from "./rules";

const still = { move: { x: 0, y: 0 } };
const timing = laneTiming(manifest);

/** a가 폭탄을 든 무대 (시드와 상관없이 a로 고정) */
function withA(players = ["a", "b"]): BombPassWorld {
  const w = rules.world(createRng(1), CONFIGS.normal, players);
  return { ...w, bomb: { holder: "a", since: 0, fuseEnd: BOMB.fuseSteps } };
}
const body = (
  id: string,
  x: number,
  y: number,
  n: number,
  extra?: Partial<BombPassBody>,
): BombPassBody => ({
  id,
  index: id.charCodeAt(0) - 97,
  x,
  y,
  n,
  hold: false,
  out: null,
  facing: 1,
  moving: false,
  ...extra,
});
const actor = (b: BombPassBody) => ({ id: b.id, body: b });

describe("bomb-pass 계약", () => {
  it("각자 진행형 계약 테스트를 통과한다 (touch 포함)", () => {
    expect(checkLaneContract(manifest, rules)).toEqual([]);
  });

  it("방에만 나오고 오늘의 도전에는 나오지 않는다 (SPEC M5-104)", () => {
    expect(manifest.modes).toEqual(["room"]);
  });
});

describe("무대", () => {
  it("폭탄은 1개, 처음 든 사람은 시드로 무작위, 30초", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `p${String(i).padStart(2, "0")}`);
    const holders = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      const w = rules.world(createRng(seed), CONFIGS.normal, ids);
      expect(w.bomb).toMatchObject({ since: 0, fuseEnd: 30 * 60 });
      expect(ids).toContain(w.bomb!.holder);
      holders.add(w.bomb!.holder);
    }
    expect(holders.size).toBeGreaterThan(5);
    // 같은 시드·참가자면 같은 무대
    expect(rules.world(createRng(7), CONFIGS.normal, ids)).toEqual(
      rules.world(createRng(7), CONFIGS.normal, ids),
    );
  });

  it("혼자여도 폭탄을 들고, 참가자가 없으면 폭탄이 없다", () => {
    expect(rules.world(createRng(1), CONFIGS.normal, ["solo"]).bomb?.holder).toBe("solo");
    expect(rules.world(createRng(1), CONFIGS.normal).bomb).toBe(null);
  });

  it("남은 시간은 10초부터 가린다 (그리기 값)", () => {
    expect(BOMB.hideSteps * STEP_MS).toBeCloseTo(10_000);
  });

  it("시작 몸은 참가자 순서대로 둘레에 서고, 든 사람을 몸에 적는다", () => {
    const w = withA();
    const a = rules.start(w, { id: "a", index: 0 });
    const b = rules.start(w, { id: "b", index: 1 });
    expect(a.hold).toBe(true);
    expect(b.hold).toBe(false);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(TOUCH_DIST);
  });
});

describe("걸음", () => {
  it("폭탄 든 사람은 1.15배 빠르다", () => {
    const w = withA();
    const right = { move: { x: 1, y: 0 } };
    const a = rules.step(w, body("a", 0, 0, 0), right, 500);
    const b = rules.step(w, body("b", 0, 0, 0), right, 500);
    expect(b.x).toBeCloseTo(CONFIGS.normal.speed / 2);
    expect(a.x).toBeCloseTo((CONFIGS.normal.speed / 2) * BOMB.holderSpeed);
  });

  it("든 사람의 걸음 시계로 30초가 되면 그 걸음에 터지고 사건을 낸다", () => {
    const w = withA();
    const before = body("a", 0, 0, BOMB.fuseSteps - 1, { hold: true });
    const after = rules.step(w, before, still, STEP_MS);
    expect(after).toMatchObject({ n: BOMB.fuseSteps, hold: true, out: BOMB.fuseSteps });
    expect(rules.finished(w, after)).toBe(true);
    expect(rules.emit(w, before, after, 1830)).toEqual({
      t: "boom",
      id: "a",
      step: BOMB.fuseSteps,
      arrive: 1830,
    });
    // 터진 뒤로는 움직이지 않고 사건도 다시 내지 않는다
    const later = rules.step(w, after, { move: { x: 1, y: 1 } }, STEP_MS);
    expect(later).toMatchObject({ x: 0, y: 0, out: BOMB.fuseSteps, hold: false });
    expect(rules.emit(w, after, later, 1831)).toBe(undefined);
  });

  it("이상한 이동 값은 0으로, 무대 밖으로 나가지 않는다", () => {
    const w = withA();
    const b0 = body("b", 0, 0, 0);
    expect(rules.step(w, b0, { move: { x: "1", y: null } }, 1000)).toEqual({ ...b0, n: 1 });
    const far = rules.step(w, b0, { move: { x: -99, y: 99 } }, 60_000);
    expect(far.x).toBeCloseTo(-w.width / 2 + 0.45);
    expect(far.y).toBeCloseTo(w.height / 2 - 0.45);
  });
});

describe("넘김 (touch)", () => {
  const w = withA();
  const a = body("a", 0, 0, 100, { hold: true });
  const near = body("b", TOUCH_DIST, 0, 90);

  it("닿으면 넘기고, 남은 걸음 − 비행 걸음을 도착 걸음에 이어 붙인다", () => {
    const fuseEnd = 131 + (BOMB.fuseSteps - 100) - BOMB.flightSteps;
    const e = rules.touch(w, actor(a), actor(near), 131);
    expect(e).toEqual({ t: "pass", from: "a", to: "b", step: 100, arrive: 131, fuseEnd });
    expect(rules.apply(w, e).bomb).toEqual({
      holder: "b",
      giver: "a",
      passStep: 100,
      since: 131,
      fuseEnd,
    });
    expect(w.bomb!.holder).toBe("a"); // 받은 world는 그대로
  });

  it("넘긴 사람은 그다음 걸음부터 폭탄이 없고, 받는 사람은 도착 걸음 전까지 몸이 그대로다", () => {
    const after = rules.apply(w, rules.touch(w, actor(a), actor(near), 131));
    expect(rules.step(after, a, still, STEP_MS).hold).toBe(false);
    const right = { move: { x: 1, y: 0 } };
    expect(rules.step(after, body("b", 3, 0, 129), right, STEP_MS)).toEqual(
      rules.step(w, body("b", 3, 0, 129), right, STEP_MS),
    );
    expect(rules.step(after, body("b", 3, 0, 130), still, STEP_MS).hold).toBe(true);
  });

  it("멀면, 안 들었으면, 상대가 터졌으면, 폭발 뒤면, 참가자가 아니면 넘기지 않는다", () => {
    expect(rules.touch(w, actor(a), actor(body("b", TOUCH_DIST + 0.01, 0, 90)), 131)).toBe(
      undefined,
    );
    expect(rules.touch(w, actor(near), actor(a), 131)).toBe(undefined);
    expect(rules.touch(w, actor(a), actor({ ...near, out: 80 }), 131)).toBe(undefined);
    expect(rules.touch(w, actor({ ...a, out: 100 }), actor(near), 131)).toBe(undefined);
    const boomed = { ...w, boom: { id: "c", step: 90, arrive: 130 } };
    expect(rules.touch(boomed, actor(a), actor(near), 131)).toBe(undefined);
    expect(rules.touch(w, actor(a), { id: "zed", body: { ...near, id: "zed" } }, 131)).toBe(
      undefined,
    );
  });

  it(`받은 뒤 ${BOMB.noReturnSteps}걸음(0.8초)은 준 사람에게 되넘기지 못한다, 다른 사람에게는 된다`, () => {
    const three = withA(["a", "b", "c"]);
    const passed = rules.apply(three, rules.touch(three, actor(a), actor(near), 131));
    const b = (n: number) => body("b", 0, 0, n, { hold: true });
    const back = (n: number) =>
      rules.touch(passed, actor(b(n)), actor(body("a", 0.5, 0, n)), n + 31);
    expect(back(131 + BOMB.noReturnSteps - 1)).toBe(undefined);
    expect(back(131 + BOMB.noReturnSteps)).toMatchObject({ t: "pass", to: "a" });
    expect(rules.touch(passed, actor(b(131)), actor(body("c", 0.5, 0, 131)), 162)).toMatchObject({
      to: "c",
    });
  });

  it("남은 시간이 비행 시간(0.5초) 미만이면 넘기지 못한다, 같으면 된다", () => {
    const at = (n: number) =>
      rules.touch(w, actor({ ...a, n }), actor(near), n + 31) as { fuseEnd: number } | undefined;
    expect(at(BOMB.fuseSteps - BOMB.flightSteps + 1)).toBe(undefined);
    // 같으면 도착 걸음에 바로 터진다 (받는 사람 화면에서 날아오자마자)
    expect(at(BOMB.fuseSteps - BOMB.flightSteps)?.fuseEnd).toBe(
      BOMB.fuseSteps - BOMB.flightSteps + 31,
    );
  });

  it("상대 몸 모양을 믿지 않는다 (클라이언트가 고른 기록)", () => {
    for (const bad of [null, undefined, 1, "x", {}, { x: "0", y: 0, out: null }, { x: 0, y: 0 }]) {
      expect(rules.touch(w, actor(a), { id: "b", body: bad as never }, 131)).toBe(undefined);
    }
  });

  it("서버 판정(touchLaneEvent)은 보던 걸음이 0.5초(30걸음)보다 멀면 거절한다", () => {
    const judge = (m: number) =>
      touchLaneEvent(
        rules,
        w,
        { ...actor(a), step: 100 },
        { ...actor(near), step: m },
        131,
        timing,
      );
    expect(judge(70)).toBeDefined();
    expect(judge(69)).toBe(undefined);
  });

  it("넘김 사건을 반영하면 받은 사람은 도착 걸음부터 든다 (applyLaneEvents)", () => {
    const e = rules.touch(w, actor(a), actor(body("b", 0.5, 0, 90)), 131)!;
    const after = applyLaneEvents(rules, w, [{ e }]);
    expect(holdingAt(after, "b", 130)).toBe(undefined);
    expect(holdingAt(after, "b", 131)?.holder).toBe("b");
  });
});

describe("폭발 (apply boom)", () => {
  it("한 번 터지면 폭탄이 없어지고, 나머지는 도착 걸음에 끝난다 (그 전 걸음은 이미 앞서 예측했을 수 있다)", () => {
    const w = withA(["a", "b", "c"]);
    const next = rules.apply(w, { t: "boom", id: "a", step: 1800, arrive: 1840 });
    expect(next.bomb).toBe(null);
    expect(next.boom).toEqual({ id: "a", step: 1800, arrive: 1840 });
    expect(rules.finished(next, body("b", 0, 0, 1839))).toBe(false);
    expect(rules.finished(next, body("b", 0, 0, 1840))).toBe(true);
    expect(rules.finished(w, body("b", 0, 0, 1840))).toBe(false);
  });

  it("혼자면 터질 때까지 끝나지 않는다", () => {
    const w = rules.world(createRng(1), CONFIGS.normal, ["solo"]);
    expect(rules.finished(w, body("solo", 0, 0, 10, { hold: true }))).toBe(false);
  });

  it("주인이 다른 사건·이상한 사건은 무시한다", () => {
    const w = withA();
    expect(rules.apply(w, { t: "boom", id: "b", step: 1, arrive: 2 })).toBe(w);
    expect(rules.apply(w, { t: "pass", from: "b", to: "a", step: 1, arrive: 2, fuseEnd: 3 })).toBe(
      w,
    );
    for (const bad of [null, 1, "x", {}, { t: "boom" }, { t: "zap", step: 1, arrive: 1 }]) {
      expect(rules.apply(w, bad)).toBe(w);
    }
    // 터진 뒤에는 어떤 사건도 바꾸지 않는다
    const boomed = rules.apply(w, { t: "boom", id: "a", step: 5, arrive: 40 });
    expect(rules.apply(boomed, { t: "boom", id: "a", step: 6, arrive: 41 })).toBe(boomed);
  });
});

describe("순위", () => {
  const b = (id: string, extra: Partial<BombPassBody>) => body(id, 0, 0, 1840, extra);

  it("터진 사람이 꼴찌, 나머지는 공동 1등", () => {
    const ranked = rules.ranking([
      { playerId: "a", body: b("a", { out: 1800 }) },
      { playerId: "b", body: b("b", {}) },
      { playerId: "c", body: b("c", {}) },
    ]);
    expect(ranked.map((e) => [e.playerId, e.rank, e.value])).toEqual([
      ["b", 1, Math.round(1840 * STEP_MS)],
      ["c", 1, Math.round(1840 * STEP_MS)],
      ["a", 3, 30000],
    ]);
  });

  it("터지지 않고 제한시간이 끝나면 그때 든 사람이 꼴찌", () => {
    const ranked = rules.ranking([
      { playerId: "a", body: b("a", {}) },
      { playerId: "b", body: b("b", { hold: true }) },
    ]);
    expect(ranked.map((e) => [e.playerId, e.rank])).toEqual([
      ["a", 1],
      ["b", 2],
    ]);
  });
});

describe("그리기 값 (방향·움직임)", () => {
  it("왼쪽으로 가면 왼쪽을 보고, 멈추면 방향을 그대로 두고 걷기를 멈춘다", () => {
    const w = withA();
    const left = rules.step(w, body("b", 0, 0, 0), { move: { x: -1, y: 0 } }, STEP_MS);
    expect(left).toMatchObject({ facing: -1, moving: true });
    const up = rules.step(w, left, { move: { x: 0, y: -1 } }, STEP_MS);
    expect(up).toMatchObject({ facing: -1, moving: true });
    expect(rules.step(w, up, still, STEP_MS)).toMatchObject({ facing: -1, moving: false });
  });
});

describe("decode", () => {
  it("모양이 틀리면 던진다", () => {
    expect(() => rules.decode({ id: "a", x: 0 })).toThrow();
    expect(() => rules.decode({ ...body("a", 0, 0, 0), hold: 0 })).toThrow();
    expect(() => rules.decode({ ...body("a", 0, 0, 0), facing: 0 })).toThrow();
    expect(() => rules.decode({ ...body("a", 0, 0, 0), moving: "y" })).toThrow();
    const ok = body("a", 1, 2, 3, { hold: true });
    expect(rules.decode(JSON.parse(JSON.stringify(ok)))).toEqual(ok);
  });
});
