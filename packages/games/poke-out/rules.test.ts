import type { InputFrame, PlayerSlot } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { checkRealtimeContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import {
  DEFAULT_CONFIG as C,
  type PokeOutInput,
  type PokeOutState,
  rules,
  stageTiles,
  onStage,
} from "./rules";

const DT = 1000 / manifest.tickRate; // 50ms
const rng = createRng(1);
const slots = (n: number): PlayerSlot[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, index: i }));

/** n명으로 시작하고 위치·방향을 덮어쓴다. 무대는 넓게(20) 잡아 테스트 중 떨어지지 않게 한다 */
function setup(
  placements: { x: number; y: number; fx?: number; fy?: number }[],
  radius = 20,
): PokeOutState {
  const s = rules.init(slots(placements.length), rng, C);
  placements.forEach((p, i) => {
    const b = s.bodies[i]!;
    b.x = p.x;
    b.y = p.y;
    b.fx = p.fx ?? 1;
    b.fy = p.fy ?? 0;
  });
  return { ...s, startRadius: radius };
}

type Script = (tick: number) => InputFrame<PokeOutInput>;
function run(state: PokeOutState, ticks: number, script: Script = () => ({})): PokeOutState {
  let s = state;
  for (let i = 1; i <= ticks; i++) s = rules.step(s, script(i), DT, rng);
  return s;
}
const body = (s: PokeOutState, id: string) => s.bodies.find((b) => b.id === id)!;
const press =
  (id: string, atTick: number): Script =>
  (t) =>
    t === atTick ? { [id]: { action1: true } } : {};

/** 공격 시작 틱 기준 명중 틱 = 시작 + attackMs/2 ÷ DT (여의봉이 다 늘어난 순간) */
const HIT_DELAY = C.attackMs / 2 / DT; // 3
const KNOCK_TICKS = C.knockbackMs / DT; // 4

describe("poke-out 계약", () => {
  it("계약 테스트 통과 (1명·12명, 결정성, 직렬화 왕복, 순위 형식)", () => {
    expect(checkRealtimeContract(manifest, rules)).toEqual([]);
  });

  it("시간 조건: 쿨타임 > 스턴 + 반응 여유 0.3초 (docs/GAMES.md)", () => {
    expect(C.cooldownMs).toBeGreaterThan(C.stunMs + 300);
  });
});

describe("시작 배치", () => {
  it("4명: 반지름 0.6 위치에 같은 간격, 모두 중앙을 바라본다", () => {
    const s = rules.init(slots(4), rng, C);
    expect(s.startRadius).toBe(6); // 4 + 0.5 × 4
    expect(s.bodies.map((b) => [b.x, b.y, b.fx + 0, b.fy + 0])).toEqual([
      [0, -3.6, 0, 1],
      [3.6, 0, -1, 0],
      [0, 3.6, 0, -1],
      [-3.6, 0, 1, 0],
    ]);
  });

  it("혼자면 허수아비 3개를 함께 배치하고 시작 반지름에 포함", () => {
    const s = rules.init(slots(1), rng, C);
    expect(s.bodies.map((b) => [b.id, b.dummy])).toEqual([
      ["p0", false],
      ["dummy-0", true],
      ["dummy-1", true],
      ["dummy-2", true],
    ]);
    expect(s.startRadius).toBe(6);
  });

  it("2명 이상이면 허수아비 없음", () => {
    expect(rules.init(slots(2), rng, C).bodies.some((b) => b.dummy)).toBe(false);
  });
});

describe("이동·방향", () => {
  it("방향은 마지막으로 움직인 방향, 멈춰도 유지", () => {
    const s = run(setup([{ x: 0, y: 0 }]), 2, (t) =>
      t === 1 ? { p0: { move: { x: 0, y: 1 } } } : ({} as InputFrame<PokeOutInput>),
    );
    const p = body(s, "p0");
    expect([p.fx, p.fy]).toEqual([0, 1]);
    expect(p.y).toBeCloseTo((C.moveSpeed * DT) / 1000);
  });

  it("대각선도 속도는 같다 (길이 1로 정규화)", () => {
    const s = run(setup([{ x: 0, y: 0 }]), 1, () => ({ p0: { move: { x: 1, y: 1 } } }));
    const p = body(s, "p0");
    expect(Math.hypot(p.x, p.y)).toBeCloseTo((C.moveSpeed * DT) / 1000);
  });

  it("범위 밖·NaN 입력은 잘라낸다", () => {
    const s = run(setup([{ x: 0, y: 0 }]), 1, () => ({
      p0: { move: { x: 100, y: Number.NaN } } as PokeOutInput,
    }));
    expect([body(s, "p0").x, body(s, "p0").y]).toEqual([(C.moveSpeed * DT) / 1000, 0]);
  });
});

describe("여의봉", () => {
  const duel = () =>
    setup([
      { x: 0, y: 0 },
      { x: 2, y: 0, fx: -1 },
    ]);

  it("명중하면 여의봉 방향으로 넉백되고 스턴", () => {
    let s = run(duel(), 1 + HIT_DELAY, press("p0", 1));
    expect(body(s, "p1").stunMs).toBe(C.stunMs);
    expect(body(s, "p1").x).toBe(2); // 명중한 틱에는 아직 안 밀림
    s = run(s, KNOCK_TICKS);
    expect(body(s, "p1").x).toBeCloseTo(2 + C.knockbackDistance);
    expect(body(s, "p1").stunMs).toBe(C.stunMs - KNOCK_TICKS * DT);
  });

  it("사거리 밖이면 맞지 않는다", () => {
    const s = run(
      setup([
        { x: 0, y: 0 },
        { x: C.bodyRadius + C.staffLength + C.hurtHalfWidth + C.staffHalfWidth + 0.05, y: 0 },
      ]),
      1 + HIT_DELAY,
      press("p0", 1),
    );
    expect(body(s, "p1").stunMs).toBe(0);
  });

  it("바라보는 방향이 아니면 맞지 않는다", () => {
    const s = run(
      setup([
        { x: 0, y: 0, fx: 0, fy: 1 },
        { x: 2, y: 0 },
      ]),
      1 + HIT_DELAY,
      press("p0", 1),
    );
    expect(body(s, "p1").stunMs).toBe(0);
  });

  it("스턴 중에는 움직이지도 공격하지도 못한다", () => {
    let s = run(duel(), 1 + HIT_DELAY + KNOCK_TICKS, press("p0", 1));
    const x = body(s, "p1").x;
    s = run(s, 4, () => ({ p1: { move: { x: -1, y: 0 }, action1: true } }));
    expect(body(s, "p1").x).toBe(x);
    expect(body(s, "p1").attackMs).toBe(0);
  });

  it("스턴이 끝나면 다시 움직인다", () => {
    let s = run(duel(), 1 + HIT_DELAY + C.stunMs / DT, press("p0", 1));
    expect(body(s, "p1").stunMs).toBe(0);
    const x = body(s, "p1").x;
    s = run(s, 1, () => ({ p1: { move: { x: 1, y: 0 } } }));
    expect(body(s, "p1").x).toBeGreaterThan(x);
  });

  it("공격하는 동안 공격자는 움직이지 못한다", () => {
    const s = run(setup([{ x: 0, y: 0 }]), C.attackMs / DT, (t) => ({
      p0: { action1: t === 1, move: { x: 1, y: 0 } },
    }));
    expect(body(s, "p0").x).toBe(0);
  });

  it("쿨타임 중에는 다시 공격할 수 없고, 끝나면 가능", () => {
    const tap =
      (ticks: number[]): Script =>
      (t) => ({ p0: { action1: ticks.includes(t) } });
    let s = run(setup([{ x: 0, y: 0 }]), 10, tap([1, 10])); // 10틱 = 450ms 경과
    expect(body(s, "p0").attackMs).toBe(0);
    s = run(setup([{ x: 0, y: 0 }]), 21, tap([1, 21])); // 21틱 = 1000ms 경과
    expect(body(s, "p0").attackMs).toBe(C.attackMs);
  });

  it("누르고 있기만 하면 반복 공격하지 않는다 (누르는 순간에만)", () => {
    const s = run(setup([{ x: 0, y: 0 }]), 21, () => ({ p0: { action1: true } }));
    expect(body(s, "p0").attackMs).toBe(0);
  });

  describe("맞는 범위 = 보이는 캐릭터 (머리 꼭대기 ~ 발밑 그림자) + 여의봉 굵기", () => {
    // 오른쪽으로 찌르면 여의봉은 손 높이(y = -handHeight)를 지난다. 상대 발 위치(y)를 바꿔 가며 본다.
    // 여의봉 판정은 반폭 staffHalfWidth만큼 굵다 (W). 경계 밖 상대는 조준 보정 각도(20°)보다 바깥에 있다
    const W = C.staffHalfWidth;
    const at = (y: number) => {
      const s = run(
        setup([
          { x: 0, y: 0 },
          { x: 2, y },
        ]),
        1 + HIT_DELAY,
        press("p0", 1),
      );
      return body(s, "p1").stunMs > 0;
    };
    const H = C.handHeight;

    it("몸통 높이로 지나가면 맞는다", () => expect(at(0)).toBe(true));
    it("머리 꼭대기에 여의봉 가장자리가 닿으면 맞는다", () =>
      expect(at(-H + C.hurtTop + W - 0.02)).toBe(true));
    it("머리 위로 지나가면 안 맞는다", () => expect(at(-H + C.hurtTop + W + 0.05)).toBe(false));
    it("발밑 그림자에 닿으면 맞는다 (화면에서 그림자를 지나는 경우)", () =>
      expect(at(-H - C.hurtBottom - W + 0.02)).toBe(true));
    it("그림자 아래로 지나가면 안 맞는다", () =>
      expect(at(-H - C.hurtBottom - W - 0.05)).toBe(false));

    it("옆으로는 몸 반폭 + 여의봉 반폭까지", () => {
      // y = 1.2: 경계 밖(x 0.6)도 아래 방향과 약 27° 벌어져 조준 보정(20°) 대상이 아니다
      const hit = (x: number) => {
        const s = run(
          setup([
            { x: 0, y: 0, fx: 0, fy: 1 },
            { x, y: 1.2 },
          ]),
          1 + HIT_DELAY,
          press("p0", 1),
        );
        return body(s, "p1").stunMs > 0;
      };
      expect(hit(C.hurtHalfWidth + W - 0.02)).toBe(true);
      expect(hit(C.hurtHalfWidth + W + 0.05)).toBe(false);
    });
  });

  describe("조준 보정 (±aimAssistDeg)", () => {
    /** 공격자 기준 각도(도, 바라보는 방향에서 시계 방향 +)와 거리로 상대 위치 */
    const polar = (facingDeg: number, offsetDeg: number, dist: number) => {
      const a = ((facingDeg + offsetDeg) * Math.PI) / 180;
      return { x: dist * Math.cos(a), y: dist * Math.sin(a) };
    };
    const attack = (placements: { x: number; y: number; fx?: number; fy?: number }[]) =>
      run(setup(placements), 1 + HIT_DELAY + KNOCK_TICKS, press("p0", 1));

    it("8방향 사이(오른쪽에서 아래로 14°, 거리 4.2)의 상대도 그쪽으로 꺾어 맞히고, 넉백도 꺾은 방향", () => {
      // 정면(오른쪽)으로는 안 맞는 위치 (아래 "정면에 누군가 맞으면" 테스트에서 확인)
      const p = polar(0, 14, 4.2);
      const s = attack([{ x: 0, y: 0 }, p]);
      const b = body(s, "p1");
      expect(b.stunMs).toBeGreaterThan(0);
      // 넉백 방향 = 공격자 → 상대 방향
      expect(Math.atan2(b.y - p.y, b.x - p.x)).toBeCloseTo((14 * Math.PI) / 180);
      expect(Math.hypot(b.x - p.x, b.y - p.y)).toBeCloseTo(C.knockbackDistance);
    });

    it("허용 각도 밖(위로 찌를 때 25° 옆)은 꺾지 않아 안 맞는다", () => {
      const s = attack([{ x: 0, y: 0, fx: 0, fy: -1 }, polar(-90, 25, 3)]);
      expect(body(s, "p1").stunMs).toBe(0);
    });

    it("꺾어도 사거리 밖이면 꺾지 않는다", () => {
      const s = attack([{ x: 0, y: 0, fx: 0, fy: -1 }, polar(-90, 10, 6.5)]);
      expect(body(s, "p0").ax).toBe(0);
      expect(body(s, "p0").ay).toBe(-1);
      expect(body(s, "p1").stunMs).toBe(0);
    });

    it("바라보는 방향으로 누군가 맞으면 꺾지 않는다 (일직선 명중 우선)", () => {
      // p2는 꺾으면 맞는 위치지만, 정면의 p1이 맞으므로 정면으로 찌른다
      const s = attack([{ x: 0, y: 0 }, { x: 3, y: 0 }, polar(0, 14, 4.2)]);
      expect([body(s, "p1").stunMs > 0, body(s, "p2").stunMs > 0]).toEqual([true, false]);
      expect([body(s, "p0").ax, body(s, "p0").ay]).toEqual([1, 0]);
    });

    it("후보가 여럿이면 각도 차가 가장 작은 상대 쪽", () => {
      // 위로 찌를 때: p1은 오른쪽 10°, p2는 왼쪽 13° (둘 다 정면으로는 안 맞음)
      const s = attack([{ x: 0, y: 0, fx: 0, fy: -1 }, polar(-90, 10, 3.5), polar(-90, -13, 3.6)]);
      expect([body(s, "p1").stunMs > 0, body(s, "p2").stunMs > 0]).toEqual([true, false]);
    });

    it("허수아비도 보정 대상", () => {
      const s = rules.init(slots(1), rng, C);
      const me = s.bodies[0]!;
      Object.assign(me, { x: 0, y: 0, fx: 1, fy: 0 });
      const dummy = s.bodies[1]!;
      Object.assign(dummy, polar(0, 14, 4.2));
      // 나머지 허수아비는 멀리
      s.bodies[2]!.x = -10;
      s.bodies[3]!.x = -12;
      const out = run({ ...s, startRadius: 20 }, 1 + HIT_DELAY, press("p0", 1));
      expect(body(out, "dummy-0").stunMs).toBe(C.stunMs);
    });
  });

  it("대각선으로 바라보면 대각선 위의 상대가 맞는다", () => {
    const d = Math.SQRT1_2;
    const s = run(
      setup([
        { x: 0, y: 0, fx: d, fy: d },
        { x: 1.5, y: 1.5 },
        { x: 2, y: 0 }, // 정면(오른쪽)에 있어도 대각선 밖이면 안 맞음
      ]),
      1 + HIT_DELAY,
      press("p0", 1),
    );
    expect([body(s, "p1").stunMs, body(s, "p2").stunMs]).toEqual([C.stunMs, 0]);
  });

  it("일직선 위의 여러 명이 모두 맞는다", () => {
    const s = run(
      setup([
        { x: 0, y: 0 },
        { x: 1.2, y: 0 },
        { x: 2, y: 0 },
      ]),
      1 + HIT_DELAY,
      press("p0", 1),
    );
    expect([body(s, "p1").stunMs, body(s, "p2").stunMs]).toEqual([C.stunMs, C.stunMs]);
  });

  it("같은 순간 서로 맞히면 둘 다 넉백", () => {
    const s = run(duel(), 1 + HIT_DELAY + KNOCK_TICKS, (t) =>
      t === 1 ? { p0: { action1: true }, p1: { action1: true } } : ({} as InputFrame<PokeOutInput>),
    );
    expect(body(s, "p0").x).toBeCloseTo(-C.knockbackDistance);
    expect(body(s, "p1").x).toBeCloseTo(2 + C.knockbackDistance);
  });

  it("스턴 중 또 맞으면 스턴 시간이 처음부터 다시 시작 (더하지 않음)", () => {
    // p0이 p1을 오른쪽으로 밀고, 오른쪽의 p2가 스턴 중인 p1을 다시 맞힌다
    const start = setup([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 5.5, y: 0, fx: -1 },
    ]);
    const p2Press = 6;
    const script: Script = (t) => ({ p0: { action1: t === 1 }, p2: { action1: t === p2Press } });
    let s = run(start, p2Press + HIT_DELAY - 1, script);
    expect(body(s, "p1").stunMs).toBe(C.stunMs - (p2Press + HIT_DELAY - 1 - (1 + HIT_DELAY)) * DT);
    s = run(s, 1, (t) => script(t + p2Press + HIT_DELAY - 1));
    expect(body(s, "p1").stunMs).toBe(C.stunMs);
  });

  it("허수아비도 맞으면 넉백·스턴", () => {
    const s0 = rules.init(slots(1), rng, C);
    const d = s0.bodies[1]!;
    const p = s0.bodies[0]!;
    // 허수아비 바로 왼쪽에서 오른쪽을 보고 선다
    Object.assign(p, { x: d.x - 2, y: d.y, fx: 1, fy: 0 });
    const s = run({ ...s0, startRadius: 20 }, 1 + HIT_DELAY + KNOCK_TICKS, press("p0", 1));
    expect(body(s, "dummy-0").x).toBeCloseTo(d.x + C.knockbackDistance);
  });
});

describe("달리기 (input.run)", () => {
  const WALK = (C.moveSpeed * DT) / 1000;
  const RUN = WALK * C.runSpeedMul;
  const right = (extra: Partial<PokeOutInput> = {}): PokeOutInput => ({
    move: { x: 1, y: 0 },
    run: true,
    ...extra,
  });
  const SLIDE_TICKS = C.attackMs / DT; // 6
  /** 혼자면 허수아비가 생기므로(오른쪽 3.6에도 있음) 멀리 떨어진 상대 한 명을 함께 둔다 */
  const alone = (x = 0, radius = 20) =>
    setup(
      [
        { x, y: 0 },
        { x: 0, y: -10 },
      ],
      radius,
    );
  /** 1틱 달리기 → 2틱에 찌르기, 그 뒤로는 입력 없음 (공격이 끝난 틱에 걷지 않게) */
  const runPoke =
    (extra: Partial<PokeOutInput> = {}): Script =>
    (t): InputFrame<PokeOutInput> =>
      t <= 2 ? { p0: right({ action1: t === 2, ...extra }) } : {};

  it("run이면 runSpeedMul배 속도, run 없이 움직이면 걷기", () => {
    const s = run(alone(), 1, () => ({ p0: right() }));
    expect(body(s, "p0").x).toBeCloseTo(RUN);
    expect(body(s, "p0").running).toBe(true);
    const w = run(alone(), 1, () => ({ p0: right({ run: false }) }));
    expect(body(w, "p0").x).toBeCloseTo(WALK);
    expect(body(w, "p0").running).toBe(false);
  });

  it("달리다 찌르면 공격 시간 동안 slideDistance만큼 미끄러지고, 빗나가면 쿨타임이 미끄러진 시간(공격 시간 전체)만큼 길다", () => {
    // 1틱 달리기 → 2틱에 찌르기 → 3~8틱 미끄러짐 (주변에 아무도 없음)
    const s = run(alone(), 2 + SLIDE_TICKS, runPoke());
    const b = body(s, "p0");
    expect(b.x).toBeCloseTo(RUN + C.slideDistance);
    expect(b.sliding).toBe(false);
    // 공격 시작 후 attackMs 경과: 일반이면 cooldownMs - attackMs 남음, 달리기 찌르기는 + attackMs
    expect(b.cooldownMs).toBe(C.cooldownMs + C.attackMs - C.attackMs);
  });

  it("걸으며 찌르면 미끄러지지 않고 쿨타임도 일반", () => {
    const s = run(alone(), 2 + SLIDE_TICKS, runPoke({ run: false }));
    expect(body(s, "p0").x).toBeCloseTo(WALK);
    expect(body(s, "p0").cooldownMs).toBe(C.cooldownMs - C.attackMs);
  });

  it("달리기 찌르기가 맞으면 그 순간 미끄러짐이 멈추고(쿨타임 = 기본 + 미끄러진 시간), 상대 넉백은 runKnockbackMul배", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 3, y: 0, fx: -1 },
    ]);
    const script = runPoke();
    // 2틱에 찌르기 → 명중은 2 + HIT_DELAY틱 (여의봉이 다 늘어난 순간)
    const hit = run(start, 2 + HIT_DELAY, script);
    const a = body(hit, "p0");
    const slid = HIT_DELAY * DT; // 명중까지 미끄러진 시간
    expect(a.sliding).toBe(false);
    // 공격 시작 후 slid ms 경과 → 남은 쿨타임 = (기본 + 미끄러진 시간) - 경과
    expect(a.cooldownMs).toBe(C.cooldownMs + slid - slid);
    // 이후로는 더 미끄러지지 않는다
    const later = run(hit, SLIDE_TICKS, script);
    expect(body(later, "p0").x).toBeCloseTo(a.x);
    // 상대 넉백
    const p1 = body(later, "p1");
    expect(p1.x).toBeCloseTo(3 + C.knockbackDistance * C.runKnockbackMul);
  });

  it("찌른 뒤에는 run을 놓았다 다시 켜야(2연타) 달린다", () => {
    // 1틱 달리기, 2틱 찌르기, 이동·run을 계속 유지 → 공격이 끝난 틱(2 + SLIDE_TICKS)부터 걷기
    const after = run(alone(), 2 + SLIDE_TICKS, (t) => ({
      p0: right({ action1: t === 2 }),
    }));
    expect(body(after, "p0").running).toBe(false);
    const x = body(after, "p0").x;
    expect(x).toBeCloseTo(RUN + C.slideDistance + WALK);
    // run을 한 틱 놓았다가 다시 켜면 달린다
    let s = run(after, 1, () => ({ p0: right({ run: false }) }));
    s = run(s, 1, () => ({ p0: right() }));
    expect(body(s, "p0").running).toBe(true);
    expect(body(s, "p0").x).toBeCloseTo(x + WALK + RUN);
  });

  it("맞으면 달리기가 풀리고, run을 유지해도 다시 2연타하기 전까지 걷는다", () => {
    // p1이 오른쪽으로 달리는 중에 p0에게 맞는다
    const s0 = setup([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]);
    const script: Script = (t) => ({ p0: { action1: t === 1 }, p1: right() });
    let s = run(s0, 1 + HIT_DELAY, script);
    expect(body(s, "p1").running).toBe(false);
    expect(body(s, "p1").runBlocked).toBe(true);
    // 스턴이 끝난 뒤에도 run을 계속 누르고 있으면 걷기
    s = run(s, C.stunMs / DT, script);
    const x = body(s, "p1").x;
    s = run(s, 1, script);
    expect(body(s, "p1").x).toBeCloseTo(x + WALK);
  });

  it("미끄러지다 무대 밖으로 나가면 탈락", () => {
    // 무대 반지름 3: 1.5에서 1틱 달리고 찌르면 1.5 + RUN + 1.2 > 3
    const s = run(
      setup(
        [
          { x: 1.5, y: 0 },
          { x: -2.5, y: 0 },
        ],
        3,
      ),
      2 + SLIDE_TICKS,
      (t) => ({
        p0: right({ action1: t === 2 }),
      }),
    );
    expect(body(s, "p0").outAt).not.toBeNull();
  });
});

describe("겹침 방지", () => {
  it("겹치면 서로 반씩 떨어뜨려 2 × 반지름 거리로", () => {
    const s = run(
      setup([
        { x: 0, y: 0 },
        { x: 0.4, y: 0 },
      ]),
      1,
    );
    expect(body(s, "p0").x).toBeCloseTo(-0.2);
    expect(body(s, "p1").x).toBeCloseTo(0.6);
  });

  it("완전히 같은 위치도 결정적으로 떨어뜨린다", () => {
    const s = run(
      setup([
        { x: 1, y: 1 },
        { x: 1, y: 1 },
      ]),
      1,
    );
    expect([body(s, "p0").x, body(s, "p1").x]).toEqual([0.6, 1.4]);
  });
});

describe("무대·탈락·순위", () => {
  describe("타일 무대 (stageTiles)", () => {
    const stage = stageTiles(C, 6, 12345);
    const dist = (t: { i: number; j: number }) =>
      Math.hypot((t.i + 0.5) * C.tileSize, (t.j + 0.5) * C.tileSize);
    const removable = stage.tiles.filter((t) => t.goneAt !== Infinity);

    it("중심이 시작 반지름 안인 칸만 무대, 중심이 minRadius 안인 칸은 끝까지 남는다", () => {
      expect(stage.tiles.every((t) => dist(t) <= 6)).toBe(true);
      expect(
        stage.tiles.filter((t) => dist(t) <= C.minRadius).every((t) => t.goneAt === Infinity),
      ).toBe(true);
      expect(removable.every((t) => dist(t) > C.minRadius)).toBe(true);
      // 반지름 6 안의 칸 수 (격자 계산) — 원 넓이 π·36 ≈ 113 근처
      expect(stage.tiles.length).toBe(112);
    });

    it("shrinkStartMs에 첫 타일이 빨개지고, tileWarnMs 뒤 사라지며, 마지막 타일은 shrinkEndMs에 사라진다", () => {
      const warns = removable.map((t) => t.warnAt).sort((a, b) => a - b);
      expect(warns[0]).toBe(C.shrinkStartMs);
      expect(Math.max(...removable.map((t) => t.goneAt))).toBe(C.shrinkEndMs);
      expect(removable.every((t) => t.goneAt - t.warnAt === C.tileWarnMs)).toBe(true);
    });

    it("바깥부터 사라진다: 중심 거리가 tileSize 넘게 더 먼 타일이 먼저", () => {
      for (const a of removable)
        for (const b of removable)
          if (dist(a) > dist(b) + C.tileSize) expect(a.warnAt).toBeLessThanOrEqual(b.warnAt);
    });

    it("같은 시드면 같은 순서, 다른 시드면 순서가 달라진다", () => {
      const order = (seed: number) =>
        stageTiles(C, 6, seed)
          .tiles.filter((t) => t.goneAt !== Infinity)
          .sort((a, b) => a.warnAt - b.warnAt)
          .map((t) => `${t.i},${t.j}`);
      expect(order(1)).toEqual(order(1));
      expect(order(1)).not.toEqual(order(2));
    });

    it("빨간 동안은 서 있을 수 있고, 사라지는 순간부터 낙사 칸", () => {
      const t = removable[0]!;
      const x = (t.i + 0.5) * C.tileSize;
      const y = (t.j + 0.5) * C.tileSize;
      expect(onStage(stage, C, x, y, t.warnAt)).toBe(true);
      expect(onStage(stage, C, x, y, t.goneAt - 1)).toBe(true);
      expect(onStage(stage, C, x, y, t.goneAt)).toBe(false);
    });
  });

  it("발 밑 타일이 사라지면 그 틱에 낙사", () => {
    const s0 = setup(
      [
        { x: 0, y: 0 },
        { x: 0, y: 0.5 },
      ],
      6,
    );
    const stage = stageTiles(C, 6, s0.tileSeed);
    // 가장 먼저 사라지는 타일 위에 p0을 세운다
    const first = stage.tiles.reduce((a, b) => (b.goneAt < a.goneAt ? b : a));
    s0.bodies[0]!.x = (first.i + 0.5) * C.tileSize;
    s0.bodies[0]!.y = (first.j + 0.5) * C.tileSize;
    const ticks = first.goneAt / DT;
    const before = run(s0, ticks - 1);
    expect(body(before, "p0").outAt).toBeNull();
    const after = run(before, 1);
    expect(body(after, "p0").outAt).toBe(first.goneAt);
    expect(body(after, "p1").outAt).toBeNull(); // 중앙은 끝까지 남는다
  });

  it("중심이 무대 밖으로 나가면 탈락, 2명 중 1명 남으면 종료", () => {
    let s = setup(
      [
        { x: 4.5, y: 0 },
        { x: -4, y: 0 },
      ],
      5,
    );
    s = run(s, 10, () => ({ p0: { move: { x: 1, y: 0 } } }));
    // 4.5에서 x가 5.0에 **닿는** 순간 탈락이다 (타일 5는 중심이 반지름 밖이라 무대가 아니다).
    // 나누어떨어지는 속도(5.0/초 → 틱당 0.25)에서는 딱 2틱이므로 올림으로 센다
    const outTick = Math.ceil(0.5 / ((C.moveSpeed * DT) / 1000));
    expect(body(s, "p0").outAt).toBe(outTick * DT);
    expect(rules.isOver(s, s.t)).toBe(true);
    expect(rules.ranking(s)).toEqual([
      { playerId: "p0", value: outTick * DT, rank: 2 },
      { playerId: "p1", value: 500, rank: 1 },
    ]);
  });

  it("탈락하면 더 이상 움직이지 않는다", () => {
    let s = setup(
      [
        { x: 4.9, y: 0 },
        { x: 0, y: 0 },
      ],
      5,
    );
    s = run(s, 1, () => ({ p0: { move: { x: 1, y: 0 } } }));
    const x = body(s, "p0").x;
    s = run(s, 3, () => ({ p0: { move: { x: -1, y: 0 } } }));
    expect(body(s, "p0").x).toBe(x);
  });

  it("같은 틱에 떨어진 사람은 같은 순위", () => {
    const s = run(
      setup(
        [
          { x: 0, y: 0 },
          { x: 5.1, y: 0 },
          { x: -5.1, y: 0 },
        ],
        5,
      ),
      1,
    );
    expect(rules.ranking(s).map((r) => [r.playerId, r.rank])).toEqual([
      ["p0", 1],
      ["p1", 2],
      ["p2", 2],
    ]);
  });

  it("시간 종료 시 살아남은 사람은 공동 1위", () => {
    // 중앙 근처에 모여 있으면 최소 반지름(2.5) 안이라 끝까지 산다
    let s = setup([
      { x: -0.8, y: 0 },
      { x: 0, y: 0 },
      { x: 0.8, y: 0 },
    ]);
    s = { ...s, startRadius: 6 };
    const ticks = (manifest.durationSec * 1000) / DT;
    s = run(s, ticks);
    expect(rules.isOver(s, s.t)).toBe(true);
    expect(rules.ranking(s).map((r) => r.rank)).toEqual([1, 1, 1]);
  });

  it("1인: 순위에는 플레이어만, 허수아비가 남아 있어도 내가 떨어지면 종료", () => {
    const s0 = rules.init(slots(1), rng, C);
    expect(rules.isOver(s0, 0)).toBe(false);
    s0.bodies[0]!.x = 100;
    const s = run(s0, 1);
    expect(rules.isOver(s, s.t)).toBe(true);
    expect(rules.ranking(s)).toEqual([{ playerId: "p0", value: DT, rank: 1 }]);
  });
});

// M4-3: 내 캐릭터 예측 (SPEC Q54). 이동만 미리 반영하고, 그 결과가 서버 step과 같아야 한다
describe("늦게 도착한 입력 보정 (compensate, ADR-22)", () => {
  const right: PokeOutInput = { move: { x: 1, y: 0 } };
  const left: PokeOutInput = { move: { x: -1, y: 0 } };
  const start = () =>
    setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);

  it("오른쪽으로 2틱 간 상태를 '처음부터 왼쪽'으로 고치면 왼쪽으로 2틱 간 것과 같다", () => {
    let wentRight = start();
    let wentLeft = start();
    for (let i = 0; i < 2; i++) {
      wentRight = rules.step(wentRight, { p0: right }, DT, rng);
      wentLeft = rules.step(wentLeft, { p0: left }, DT, rng);
    }
    const fixed = body(rules.compensate!(wentRight, "p0", right, left, 2 * DT), "p0");
    expect(fixed.x).toBeCloseTo(body(wentLeft, "p0").x, 9);
    expect(fixed.y).toBeCloseTo(body(wentLeft, "p0").y, 9);
    expect(fixed.fx).toBe(-1); // 바라보는 방향도 새 입력 쪽
  });

  it("달리기 속도도 같은 함수로 계산한다 (걷다가 늦게 온 달리기)", () => {
    const s = start();
    const fixed = body(rules.compensate!(s, "p0", right, { ...right, run: true }, DT), "p0");
    const walked = body(rules.predict!(s, "p0", right, DT), "p0").x;
    expect(fixed.x - body(s, "p0").x).toBeCloseTo(walked * (C.runSpeedMul - 1), 9);
    expect(fixed.running).toBe(true);
  });

  it("멈춤으로 고치면 그동안 간 만큼 되돌리고 바라보는 방향은 그대로", () => {
    const moved = rules.step(start(), { p0: right }, DT, rng);
    const fixed = body(rules.compensate!(moved, "p0", right, { move: { x: 0, y: 0 } }, DT), "p0");
    expect(fixed.x).toBeCloseTo(0, 9);
    expect(fixed.fx).toBe(1);
    expect(fixed.running).toBe(false);
  });

  it("스턴·공격 중·떨어진 뒤에는 고치지 않는다 (그동안은 입력과 상관없이 움직였다)", () => {
    for (const set of [
      (b: ReturnType<typeof body>) => (b.stunMs = C.stunMs),
      (b: ReturnType<typeof body>) => (b.attackMs = C.attackMs),
      (b: ReturnType<typeof body>) => (b.outAt = 1000),
    ]) {
      const s = start();
      set(body(s, "p0"));
      expect(rules.compensate!(s, "p0", right, left, DT)).toBe(s);
    }
  });

  it("다른 사람은 그대로, 범위 밖 입력은 잘라낸다", () => {
    const s = start();
    const fixed = rules.compensate!(s, "p0", undefined, { move: { x: 99, y: Number.NaN } }, DT);
    expect(body(fixed, "p1")).toEqual(body(s, "p1"));
    expect(body(fixed, "p0").x).toBeCloseTo(body(rules.predict!(s, "p0", right, DT), "p0").x, 9);
  });
});

describe("예측 (predict)", () => {
  const right: PokeOutInput = { move: { x: 1, y: 0 } };
  const predict = (s: PokeOutState, input: PokeOutInput, id = "p0") =>
    rules.predict!(s, id, input, DT);

  it("이동 결과가 같은 입력으로 돌린 step과 같다 (서버 판정과 어긋나지 않는다)", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    const predicted = body(predict(start, right), "p0");
    const stepped = body(rules.step(start, { p0: right }, DT, rng), "p0");
    expect(predicted.x).toBeCloseTo(stepped.x, 9);
    expect(predicted.y).toBeCloseTo(stepped.y, 9);
    expect(predicted.fx).toBe(stepped.fx);
  });

  it("달리기도 같은 속도로 예측한다", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    const walked = body(predict(start, right), "p0").x;
    const ran = body(predict(start, { ...right, run: true }), "p0").x;
    expect(ran).toBeCloseTo(walked * C.runSpeedMul, 9);
  });

  it("다른 사람은 움직이지 않는다 (상대는 보간으로 그린다)", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    const next = predict(start, right);
    expect(body(next, "p1")).toEqual(body(start, "p1"));
    expect(next.t).toBe(start.t);
  });

  it("스턴·넉백 중에는 예측하지 않는다 (서버가 밀어낸 위치를 그대로 그린다)", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    body(start, "p0").stunMs = C.stunMs;
    expect(predict(start, right)).toBe(start);
  });

  it("공격 중에는 예측하지 않는다 (찌르는 동안 못 움직인다)", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    body(start, "p0").attackMs = C.attackMs;
    expect(predict(start, right)).toBe(start);
  });

  it("떨어진 뒤에는 예측하지 않는다", () => {
    const start = setup([
      { x: 0, y: 0 },
      { x: 9, y: 9 },
    ]);
    body(start, "p0").outAt = 1000;
    expect(predict(start, right)).toBe(start);
  });

  it("내가 스냅샷에 없으면 상태를 그대로 돌려준다", () => {
    const start = setup([{ x: 0, y: 0 }]);
    expect(predict(start, right, "gone")).toBe(start);
  });

  it("범위 밖·NaN 입력은 잘라낸다 (step과 같은 sanitize)", () => {
    const start = setup([{ x: 0, y: 0 }]);
    const wild = { move: { x: 99, y: Number.NaN } } as unknown as PokeOutInput;
    const predicted = body(predict(start, wild), "p0");
    const stepped = body(rules.step(start, { p0: wild }, DT, rng), "p0");
    expect(predicted.x).toBeCloseTo(stepped.x, 9);
    expect(predicted.y).toBeCloseTo(stepped.y, 9);
  });
});
