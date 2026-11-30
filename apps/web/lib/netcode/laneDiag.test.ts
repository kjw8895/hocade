// 방 화면 진단(?diag=1)의 요약 계산
import type { LaneFrame, LaneSnapshot } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import { createLaneDiag } from "./laneDiag";

const s = (y: number): LaneSnapshot => ({ bodies: { you: { y } } });

describe("createLaneDiag", () => {
  it("프레임 간격·스냅샷 늦음·상대 멈춤을 센다", () => {
    const clock = { ms: 0 };
    const d = createLaneDiag(50, () => clock.ms);
    // 스냅샷: 틱 0~3은 제때, 틱 4는 120ms 늦게
    for (const [tick, at] of [
      [0, 0],
      [1, 50],
      [2, 100],
      [3, 150],
      [4, 320],
    ] as const) {
      clock.ms = at;
      d.snap(tick);
    }
    // 프레임 10개: 간격 16ms, 그중 3개는 상대가 멈춰 그려짐(앞뒤가 같은 스냅샷), 마지막 간격만 50ms
    const a = s(0);
    const b = s(1);
    const moving: LaneFrame = { past: { from: a, to: b, alpha: 0.5 } };
    const stuck: LaneFrame = { past: { from: b, to: b, alpha: 0 } };
    const kinds = [moving, moving, stuck, stuck, stuck, moving, moving, moving, moving, moving];
    kinds.forEach((f, i) => {
      clock.ms = 1000 + (i === 9 ? 16 * 8 + 50 : i * 16);
      d.frame(f);
    });
    const text = d.summary();
    expect(text).toContain("간격 p50 16 / p90 50 / 최대 50ms");
    expect(text).toContain("늦음 p50 0 / p90 120 / 최대 120ms");
    // 멈춤 3프레임: 멈춘 첫 프레임부터 다시 움직인 프레임까지 16 × 3 = 48ms
    expect(text).toContain("상대 멈춤 프레임 3/10 (30.0%) · 가장 긴 멈춤 48ms");
  });

  it("reset하면 처음부터 센다", () => {
    const clock = { ms: 0 };
    const d = createLaneDiag(50, () => clock.ms);
    d.snap(0);
    d.frame(undefined);
    d.reset();
    expect(d.summary()).toContain("상대 멈춤 프레임 0/0");
  });
});
