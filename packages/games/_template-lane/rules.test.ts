import { createRng } from "@hocade/shared";
import { checkLaneContract } from "@hocade/shared/testing";
import { describe, expect, it } from "vitest";
import { manifest } from "./manifest";
import { CONFIGS, rules } from "./rules";

const up = { move: { x: 0, y: -1 } };

describe("template-lane 계약", () => {
  it("사람마다 진행 계약 테스트를 통과한다", () => {
    expect(checkLaneContract(manifest, rules)).toEqual([]);
  });
});

describe("template-lane 규칙", () => {
  const world = rules.world(createRng(1), CONFIGS.normal);

  it("같은 시드면 같은 무대", () => {
    expect(rules.world(createRng(7), CONFIGS.normal)).toEqual(
      rules.world(createRng(7), CONFIGS.normal),
    );
  });

  it("위로 가면 결승선에서 끝난다", () => {
    let b = rules.start(world, { id: "p0", index: 0 });
    let steps = 0;
    while (!rules.finished(world, b) && steps < 10_000) {
      b = rules.step(world, b, up, 50);
      steps++;
    }
    // 초당 speed만큼 → 약 goal / (speed × 0.05) 걸음 (소수 누적 오차로 한 걸음 더 걸릴 수 있다)
    const ideal = world.goal / (CONFIGS.normal.speed * 0.05);
    expect(steps).toBeGreaterThanOrEqual(Math.floor(ideal));
    expect(steps).toBeLessThanOrEqual(Math.ceil(ideal) + 1);
  });

  it("먼저 끝낸 순, 못 끝낸 사람은 공동 꼴찌", () => {
    const b = rules.start(world, { id: "p0", index: 0 });
    expect(
      rules
        .ranking([
          { playerId: "a", body: b, finishedStep: 200 },
          { playerId: "b", body: b },
          { playerId: "c", body: b, finishedStep: 150 },
        ])
        .map((e) => [e.playerId, e.rank]),
    ).toEqual([
      ["c", 1],
      ["a", 2],
      ["b", 3],
    ]);
  });

  it("이상한 이동 값은 0으로, 무대 폭 밖으로 나가지 않는다", () => {
    const b0 = rules.start(world, { id: "p0", index: 0 });
    expect(rules.step(world, b0, { move: { x: "1", y: null } }, 1000)).toEqual(b0);
    const far = rules.step(world, b0, { move: { x: -99, y: 0 } }, 60_000);
    expect(far.x).toBe(-world.width / 2);
  });
});
