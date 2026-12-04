import { createRng } from "@hocade/shared";
import { checkRealtimeContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, rules } from "./rules";

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, index: i }));

describe("template-realtime 계약", () => {
  it("한 무대형 계약 테스트를 통과한다", () => {
    expect(checkRealtimeContract(manifest, rules)).toEqual([]);
  });
});

describe("template-realtime 규칙", () => {
  it("같은 시드면 같은 시작 위치", () => {
    const cfg = CONFIGS.normal;
    expect(rules.init(players(4), createRng(7), cfg)).toEqual(
      rules.init(players(4), createRng(7), cfg),
    );
  });

  it("무대 밖으로 나가면 탈락하고(버틴 시간 = 직전 틱), 마지막 생존자가 위", () => {
    let s = rules.init(players(2), createRng(1), CONFIGS.normal);
    s = { ...s, bodies: s.bodies.map((b, i) => (i === 0 ? { ...b, x: 4.99, y: 0 } : b)) };
    s = rules.step(s, { p0: { move: { x: 1, y: 0 } } }, 50);
    expect(s.bodies[0]!.outAt).toBe(0);
    expect(rules.isOver(s, 50)).toBe(true);
    expect(rules.ranking(s).map((e) => [e.playerId, e.rank])).toEqual([
      ["p1", 1],
      ["p0", 2],
    ]);
  });

  it("이상한 이동 값은 0으로, 범위 밖은 -1~1로 자른다", () => {
    const s0 = rules.init(players(1), createRng(1), CONFIGS.normal);
    const s1 = rules.step(s0, { p0: { move: { x: "1", y: 99 } } }, 1000);
    expect(s1.bodies[0]!.x).toBe(s0.bodies[0]!.x);
    expect(s1.bodies[0]!.y - s0.bodies[0]!.y).toBeCloseTo(CONFIGS.normal.speed, 6);
  });
});
