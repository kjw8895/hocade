// 개발용 진단 (방 화면 ?diag=1): 모바일에서 상대가 끊겨 보이는 원인을 실기기에서 가른다.
//   ① 화면 프레임이 고르지 않다 (그리기 비용, 저전력 모드)  → 프레임 간격
//   ② 스냅샷이 몰렸다 비었다 한다 (폰 Wi-Fi)                → 스냅샷 도착 간격·늦음
//   ③ 그래서 상대가 가장 최근 스냅샷에 막혀 멈춰 그려진다     → 상대 멈춤 프레임
// 씬이 매 프레임 부르는 net.frame()의 결과와 받은 스냅샷만 본다 (넷코드 동작은 바꾸지 않는다)
import type { LaneFrame } from "@hocade/shared";

/** 들고 있는 기록 수 상한 (프레임 약 60초, 스냅샷 약 60초 @60Hz) */
const MAX_FRAMES = 4000;
const MAX_SNAPS = 4000;

export interface LaneDiag {
  /** 씬이 그릴 때마다 (net.frame()의 결과) */
  frame(f: LaneFrame | undefined): void;
  /** 스냅샷을 받을 때마다 */
  snap(tick: number): void;
  reset(): void;
  /** 화면에 보여 줄 요약 (여러 줄) */
  summary(): string;
}

/** 정렬한 배열의 분위수 */
const q = (sorted: number[], p: number) =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
const ms = (v: number) => `${Math.round(v)}`;
const pct = (n: number, total: number) => (total === 0 ? "0" : ((100 * n) / total).toFixed(1));
const gapsOf = (times: number[]) => times.slice(1).map((t, i) => t - times[i]!);
const sortNum = (a: number[]) => [...a].sort((x, y) => x - y);

export function createLaneDiag(
  snapMs: number,
  now: () => number = () => performance.now(),
): LaneDiag {
  let frames: number[] = [];
  /** 프레임마다 상대가 가장 최근 스냅샷에 막혀 멈춰 그려졌는가 (앞뒤 스냅샷이 같다) */
  let stalled: boolean[] = [];
  let snaps: { at: number; tick: number }[] = [];
  let startedAt = now();

  const cap = <T>(a: T[], max: number) => (a.length > max ? a.slice(a.length - max) : a);

  return {
    frame(f) {
      frames.push(now());
      stalled.push(f?.past !== undefined && f.past.from === f.past.to);
      frames = cap(frames, MAX_FRAMES);
      stalled = cap(stalled, MAX_FRAMES);
    },
    snap(tick) {
      snaps.push({ at: now(), tick });
      snaps = cap(snaps, MAX_SNAPS);
    },
    reset() {
      frames = [];
      stalled = [];
      snaps = [];
      startedAt = now();
    },
    summary() {
      const secs = (now() - startedAt) / 1000;
      const lines = [`측정 ${secs.toFixed(1)}초`];

      const fg = gapsOf(frames);
      const fs = sortNum(fg);
      const fps = fg.length === 0 ? 0 : (1000 * fg.length) / fg.reduce((a, b) => a + b, 0);
      lines.push(
        `화면 프레임 ${fps.toFixed(1)}fps · 간격 p50 ${ms(q(fs, 0.5))} / p90 ${ms(q(fs, 0.9))} / 최대 ${ms(q(fs, 1))}ms`,
        `  25ms 넘는 프레임 ${pct(fg.filter((g) => g > 25).length, fg.length)}% · 40ms 넘음 ${pct(fg.filter((g) => g > 40).length, fg.length)}%`,
      );

      const sg = sortNum(gapsOf(snaps.map((s) => s.at)));
      // 늦음: 스냅샷 틱으로 기대한 도착 시각 대비. 가장 빨리 온 것을 0으로 본다 (시계 차이·고정 지연은 빠진다)
      const offsets = snaps.map((s) => s.at - s.tick * snapMs);
      const best = offsets.length === 0 ? 0 : Math.min(...offsets);
      const late = sortNum(offsets.map((o) => o - best));
      const rate = sg.length === 0 ? 0 : (1000 * sg.length) / sg.reduce((a, b) => a + b, 0);
      lines.push(
        `스냅샷 ${rate.toFixed(1)}개/초 · 간격 p50 ${ms(q(sg, 0.5))} / p90 ${ms(q(sg, 0.9))} / 최대 ${ms(q(sg, 1))}ms`,
        `  10ms 안에 몰려 온 것 ${pct(sg.filter((g) => g < 10).length, sg.length)}% · 늦음 p50 ${ms(q(late, 0.5))} / p90 ${ms(q(late, 0.9))} / 최대 ${ms(q(late, 1))}ms`,
      );

      // 가장 긴 멈춤: 연달아 멈춰 그려진 프레임들의 시간
      let longest = 0;
      let runStart: number | null = null;
      stalled.forEach((s, i) => {
        if (s && runStart === null) runStart = frames[i]!;
        if (!s && runStart !== null) {
          longest = Math.max(longest, frames[i]! - runStart);
          runStart = null;
        }
      });
      if (runStart !== null) longest = Math.max(longest, frames.at(-1)! - runStart);
      const n = stalled.filter(Boolean).length;
      lines.push(
        `상대 멈춤 프레임 ${n}/${stalled.length} (${pct(n, stalled.length)}%) · 가장 긴 멈춤 ${ms(longest)}ms`,
      );
      return lines.join("\n");
    },
  };
}
