"use client";

import { createRng } from "@hocade/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
// 판 생성 내부(다시 만든 횟수, 함정 지수, 정답 줄)를 보므로 게임 패키지 export 대신 상대 경로로 가져온다 (E2E와 같은 방식)
import {
  CONFIGS,
  neighbors,
  rules,
  type OneStrokeBoard,
} from "../../../../../../../packages/games/one-stroke/rules";

// 한붓그리기 판 보기 (SPEC M5-97): 지금 판 생성 값(rules.ts CONFIGS, SPEC Q134)으로 난이도마다 시드 300개를 만들어
// 측정 표와 시드 20개씩의 판을 한 화면에 그린다. 그림을 누르면 그 시드·난이도로 플레이 데모가 열린다.
// 생성 시간은 이 브라우저에서 잰 값이다 (서버 DO와 다를 수 있다)
const SEEDS = 300;
const SHOWN = 20;
const DIFFICULTIES = ["normal", "hard", "very-hard"] as const;
const NAMES = { normal: "보통", hard: "어려움", "very-hard": "매우 어려움" } as const;
/** 씬과 같은 색 (scene.ts COLORS, 줄은 첫 자리 플레이어 색) */
const COLOR = { bg: "#e8e2d2", open: "#f8f4ea", blocked: "#3f4860", line: "#ff5a5f" };

type Difficulty = (typeof DIFFICULTIES)[number];

interface Sample {
  seed: number;
  board: OneStrokeBoard;
  ms: number;
  ok: boolean;
  /** 막힌 칸이 한 덩어리(상하좌우로 이어짐)인가 */
  clump: boolean;
}

interface Group {
  difficulty: Difficulty;
  samples: Sample[];
}

/** 막힌 칸 덩어리 수 */
function clumps(b: OneStrokeBoard): number {
  const blocked = new Set(b.blocked);
  const seen = new Set<number>();
  let count = 0;
  for (const k of b.blocked) {
    if (seen.has(k)) continue;
    count++;
    const stack = [k];
    seen.add(k);
    while (stack.length > 0) {
      const c = stack.pop()!;
      for (const e of neighbors(b.n, c)) {
        if (blocked.has(e) && !seen.has(e)) {
          seen.add(e);
          stack.push(e);
        }
      }
    }
  }
  return count;
}

function measure(): Group[] {
  return DIFFICULTIES.map((difficulty) => {
    const cfg = CONFIGS[difficulty];
    const samples: Sample[] = [];
    for (let seed = 1; seed <= SEEDS; seed++) {
      const t = performance.now();
      const board = rules.board(createRng(seed), cfg);
      const ms = performance.now() - t;
      const count = board.blocked.length;
      const ok =
        count >= cfg.minBlocked &&
        count <= cfg.maxBlocked &&
        board.trap >= 0 &&
        board.trap <= cfg.maxTrap;
      samples.push({ seed, board, ms, ok, clump: clumps(board) === 1 });
    }
    return { difficulty, samples };
  });
}

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

/** 값별 개수 "3:40 4:90 …" */
function histogram(values: number[]): string {
  const counts = new Map<number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([v, n]) => `${v}:${n}`)
    .join(" ");
}

function StatsTable({ groups }: { groups: Group[] }) {
  return (
    <div className="overflow-x-auto">
      <table
        className="w-full min-w-[720px] text-left text-xs tabular-nums"
        data-testid="one-stroke-stats"
      >
        <thead>
          <tr className="border-b border-white/20">
            <th className="py-1">난이도</th>
            <th>판</th>
            <th>생성 ms (중간/95%/최대)</th>
            <th>한 번에 성공</th>
            <th>다시 만든 횟수 (평균/최대)</th>
            <th>기준 밖</th>
            <th>막힌 칸 (값:판 수)</th>
            <th>함정 지수 (10 단위:판 수)</th>
            <th>막힌 칸 한 덩어리</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const ms = g.samples.map((s) => s.ms).sort((a, b) => a - b);
            const retries = g.samples.map((s) => s.board.retries);
            const once = retries.filter((r) => r === 0).length;
            return (
              <tr
                key={g.difficulty}
                className="border-b border-white/10"
                data-testid={`stats-${g.difficulty}`}
              >
                <td className="py-1">{NAMES[g.difficulty]}</td>
                <td>{g.samples.length}</td>
                <td>
                  {pct(ms, 0.5).toFixed(1)} / {pct(ms, 0.95).toFixed(1)} /{" "}
                  {(ms.at(-1) ?? 0).toFixed(1)}
                </td>
                <td>{Math.round((once / g.samples.length) * 100)}%</td>
                <td>
                  {(retries.reduce((a, b) => a + b, 0) / g.samples.length).toFixed(1)} /{" "}
                  {Math.max(...retries)}
                </td>
                <td>{g.samples.filter((s) => !s.ok).length}</td>
                <td>{histogram(g.samples.map((s) => s.board.blocked.length))}</td>
                <td>{histogram(g.samples.map((s) => Math.floor(s.board.trap / 10) * 10))}</td>
                <td>
                  {Math.round((g.samples.filter((s) => s.clump).length / g.samples.length) * 100)}%
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 판 그림: 칸, 시작 원, 정답 보기면 정답 줄 */
function BoardSvg({ b, answer }: { b: OneStrokeBoard; answer: boolean }) {
  const size = 140;
  const c = size / b.n;
  const blocked = new Set(b.blocked);
  const center = (k: number) => [((k % b.n) + 0.5) * c, (Math.floor(k / b.n) + 0.5) * c] as const;
  const [sx, sy] = center(b.start);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="block aspect-square w-full">
      <rect width={size} height={size} fill={COLOR.bg} />
      {Array.from({ length: b.n * b.n }, (_, k) => (
        <rect
          key={k}
          x={(k % b.n) * c + 1}
          y={Math.floor(k / b.n) * c + 1}
          width={c - 2}
          height={c - 2}
          rx={c * 0.15}
          fill={blocked.has(k) ? COLOR.blocked : COLOR.open}
        />
      ))}
      {answer && (
        <polyline
          points={b.path.map((k) => center(k).join(",")).join(" ")}
          fill="none"
          stroke={COLOR.line}
          strokeWidth={c * 0.3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <circle cx={sx} cy={sy} r={c * 0.27} fill={COLOR.line} stroke="#fff" strokeWidth={2} />
      {b.end !== null && (
        <circle
          cx={center(b.end)[0]}
          cy={center(b.end)[1]}
          r={c * 0.27}
          fill="none"
          stroke={COLOR.line}
          strokeWidth={c * 0.08}
        />
      )}
    </svg>
  );
}

function BoardCard({
  s,
  difficulty,
  answer,
}: {
  s: Sample;
  difficulty: Difficulty;
  answer: boolean;
}) {
  const b = s.board;
  return (
    <Link
      href={`/dev/one-stroke?seed=${s.seed}&difficulty=${difficulty}`}
      className="flex min-w-0 flex-col gap-2 rounded-lg bg-white/5 p-2 hover:bg-white/10"
      data-testid={`board-${difficulty}-${s.seed}`}
    >
      <div className="flex flex-wrap justify-between gap-x-2 text-[11px] text-white/70 tabular-nums">
        <span className="whitespace-nowrap">시드 {s.seed}</span>
        <span className="whitespace-nowrap">
          막힘 {b.blocked.length} · 함정 {b.trap}
          {b.retries > 0 ? ` · ${b.retries + 1}번째` : ""}
          {s.ok ? "" : " · 기준 밖"}
        </span>
      </div>
      <BoardSvg b={b} answer={answer} />
    </Link>
  );
}

export default function OneStrokeBoardsPage() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [answer, setAnswer] = useState(false);

  // 900판을 만드는 데 1초쯤 걸리므로 그린 뒤에 잰다 (정적 내보내기 빌드에서는 돌지 않는다)
  useEffect(() => {
    const id = setTimeout(() => setGroups(measure()), 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="flex flex-col gap-6 text-white">
      <h1 className="text-2xl font-bold">한붓그리기 판 보기</h1>
      <p className="text-sm text-white/70">
        난이도마다 시드 1~{SEEDS}로 판을 만든다 (지금 값: rules.ts CONFIGS, SPEC Q134). 판을 누르면
        그 시드로 플레이한다. 함정 지수는 &quot;갈 곳이 적은 칸부터&quot; 긋는 풀이 100번 중 완성한
        비율(%)이라 낮을수록 막히기 쉽다.
      </p>
      <div className="flex flex-col gap-1 text-xs text-white/70">
        {DIFFICULTIES.map((d) => {
          const c = CONFIGS[d];
          return (
            <span key={d}>
              {NAMES[d]}: {c.n}×{c.n}, 막힌 칸 {c.minBlocked}~{c.maxBlocked}개, 함정 지수{" "}
              {c.maxTrap} 이하, 다시 만들기 최대 {c.maxTries}번
              {c.fixedEnd ? ", 끝 칸 고정(고리)" : ""}
            </span>
          );
        })}
      </div>
      {groups === null ? (
        <p data-testid="one-stroke-measuring">재는 중…</p>
      ) : (
        <>
          <StatsTable groups={groups} />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={answer}
              onChange={(e) => setAnswer(e.target.checked)}
              data-testid="show-answer"
            />
            정답 보기 (판을 만든 줄을 그린다. 정답은 이것 말고도 있을 수 있다)
          </label>
          {groups.map((g) => (
            <section key={g.difficulty} className="flex flex-col gap-2">
              <h2 className="text-lg font-bold">
                {NAMES[g.difficulty]} (처음 {SHOWN}개)
              </h2>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {g.samples.slice(0, SHOWN).map((s) => (
                  <BoardCard key={s.seed} s={s} difficulty={g.difficulty} answer={answer} />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
