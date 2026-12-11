"use client";

import { createRng } from "@hocade/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
// 판 생성 내부(다시 만든 횟수, 칸 모양)를 보므로 게임 패키지 export 대신 상대 경로로 가져온다 (E2E와 같은 방식)
import type { Cell, Grid } from "../../../../../../../packages/games/shape-fit/grid";
import {
  buildBoard,
  CONFIGS,
  gridOf,
  pieceCells,
  type ShapeFitBoard,
  type ShapeFitConfig,
} from "../../../../../../../packages/games/shape-fit/rules";

// 도형 맞추기 판 보기 (SPEC M5-94, 매우 어려움 M10-47-3): 지금 판 생성 값(rules.ts CONFIGS, SPEC Q128·Q131)으로 시드 300개를 만들어
// 칸 종류·난이도별 측정 표와 시드 20개씩의 판을 한 화면에 그린다. 그림을 누르면 그 시드로 플레이 데모가 열린다.
// 생성 시간은 이 브라우저에서 잰 값이다 (서버 DO와 다를 수 있다)
const SEEDS = 300;
const SHOWN = 20;
const DIFFICULTIES = ["normal", "hard", "very-hard"] as const;
const KINDS = ["square", "tri"] as const;
const NAMES = {
  normal: "보통",
  hard: "어려움",
  "very-hard": "매우 어려움",
  square: "사각형",
  tri: "삼각형",
} as const;
/** 씬과 같은 조각 색 (scene.ts COLORS.pieces) */
const PIECE_COLORS = ["#e24b4a", "#3b6fd8", "#f2b631", "#2fa36b", "#f07c2a", "#8a5bd6", "#1fa3b8"];

type Difficulty = (typeof DIFFICULTIES)[number];
type Kind = (typeof KINDS)[number];

interface Sample {
  seed: number;
  board: ShapeFitBoard;
  ms: number;
  tries: number;
  ok: boolean;
}

interface Group {
  difficulty: Difficulty;
  kind: Kind;
  samples: Sample[];
}

function measure(): Group[] {
  const groups: Group[] = [];
  for (const difficulty of DIFFICULTIES) {
    const cfg: ShapeFitConfig = CONFIGS[difficulty];
    const byKind: Record<Kind, Sample[]> = { square: [], tri: [] };
    for (let seed = 1; seed <= SEEDS; seed++) {
      const t = performance.now();
      const built = buildBoard(createRng(seed), cfg);
      const ms = performance.now() - t;
      byKind[built.board.grid].push({ seed, ms, ...built });
    }
    for (const kind of KINDS) groups.push({ difficulty, kind, samples: byKind[kind] });
  }
  return groups;
}

const pct = (sorted: number[], p: number) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0;

/** 값별 개수 "1:107 2:32 …" */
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
        className="w-full min-w-[640px] text-left text-xs tabular-nums"
        data-testid="shape-fit-stats"
      >
        <thead>
          <tr className="border-b border-white/20">
            <th className="py-1">묶음</th>
            <th>판</th>
            <th>생성 ms (중간/95%/최대)</th>
            <th>한 번에 성공</th>
            <th>다시 만든 횟수 (평균/최대)</th>
            <th>기준 밖</th>
            <th>정답 가짓수 (값:판 수)</th>
            <th>조각 수 (값:판 수)</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => {
            const ms = g.samples.map((s) => s.ms).sort((a, b) => a - b);
            const retries = g.samples.map((s) => s.tries - 1);
            const once = g.samples.filter((s) => s.tries === 1).length;
            return (
              <tr
                key={`${g.difficulty}-${g.kind}`}
                className="border-b border-white/10"
                data-testid={`stats-${g.difficulty}-${g.kind}`}
              >
                <td className="py-1">
                  {NAMES[g.difficulty]} {NAMES[g.kind]}
                </td>
                <td>{g.samples.length}</td>
                <td>
                  {pct(ms, 0.5).toFixed(1)} / {pct(ms, 0.95).toFixed(1)} /{" "}
                  {(ms.at(-1) ?? 0).toFixed(1)}
                </td>
                <td>{Math.round((once / g.samples.length) * 100)}%</td>
                <td>
                  {(retries.reduce((a, b) => a + b, 0) / g.samples.length).toFixed(2)} /{" "}
                  {Math.max(...retries)}
                </td>
                <td>{g.samples.filter((s) => !s.ok).length}</td>
                <td>{histogram(g.samples.map((s) => s.board.solutions))}</td>
                <td>{histogram(g.samples.map((s) => s.board.pieces.length))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 칸 하나의 SVG 다각형 점 (단위 좌표 × scale, 왼쪽 위 기준) */
function points(g: Grid, c: Cell, scale: number, ox: number, oy: number): string {
  return g
    .corners(c)
    .map((p) => `${((p.x - ox) * scale).toFixed(1)},${((p.y - oy) * scale).toFixed(1)}`)
    .join(" ");
}

function bounds(g: Grid, cells: readonly Cell[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of cells) {
    for (const p of g.corners(c)) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return { minX, minY, w: maxX - minX, h: maxY - minY };
}

/** 칸들을 그린 SVG. color가 없으면 판 칸 색 */
function Cells({
  g,
  groups,
  scale,
}: {
  g: Grid;
  groups: { cells: readonly Cell[]; color?: string }[];
  scale: number;
}) {
  const b = bounds(
    g,
    groups.flatMap((x) => x.cells),
  );
  return (
    <svg width={b.w * scale + 2} height={b.h * scale + 2} className="block">
      <g transform="translate(1 1)">
        {groups.map((x, i) =>
          x.cells.map((c, j) => (
            <polygon
              key={`${i}-${j}`}
              points={points(g, c, scale, b.minX, b.minY)}
              fill={x.color ?? "#f7eed9"}
              stroke={x.color ? "#2a2622" : "#d9c8a4"}
              strokeWidth={x.color ? 0.8 : 1}
            />
          )),
        )}
      </g>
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
  const g = gridOf(b);
  const scale = b.grid === "tri" ? 16 : 13;
  return (
    <Link
      href={`/dev/shape-fit?seed=${s.seed}&difficulty=${difficulty}`}
      className="flex flex-col gap-2 rounded-lg bg-white/5 p-2 hover:bg-white/10"
      data-testid={`board-${difficulty}-${s.seed}`}
    >
      <div className="flex justify-between text-[11px] text-white/70 tabular-nums">
        <span>시드 {s.seed}</span>
        <span>
          조각 {b.pieces.length} · 정답 {b.solutions}
          {s.tries > 1 ? ` · ${s.tries}번째` : ""}
          {s.ok ? "" : " · 기준 밖"}
        </span>
      </div>
      <div className="flex min-h-24 items-center justify-center rounded bg-[#e8e0cf] p-2">
        <Cells
          g={g}
          scale={scale}
          groups={
            answer
              ? b.answer.map((pl, p) => ({
                  cells: pieceCells(b, p, pl),
                  color: PIECE_COLORS[p % PIECE_COLORS.length],
                }))
              : [{ cells: b.target }]
          }
        />
      </div>
      {/* 보관함: 플레이어가 처음 보는 방향 */}
      <div className="flex flex-wrap items-center justify-center gap-2 rounded bg-[#efe6d2] p-2">
        {b.pieces.map((piece, p) => (
          <Cells
            key={p}
            g={g}
            scale={scale * 0.6}
            groups={[{ cells: piece, color: PIECE_COLORS[p % PIECE_COLORS.length] }]}
          />
        ))}
      </div>
    </Link>
  );
}

export default function ShapeFitBoardsPage() {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [answer, setAnswer] = useState(false);

  // 1,200판을 만드는 데 1~2초 걸리므로 그린 뒤에 잰다 (정적 내보내기 빌드에서는 돌지 않는다)
  useEffect(() => {
    const id = setTimeout(() => setGroups(measure()), 0);
    return () => clearTimeout(id);
  }, []);

  return (
    <div className="flex flex-col gap-6 text-white">
      <h1 className="text-2xl font-bold">도형 맞추기 판 보기</h1>
      <p className="text-sm text-white/70">
        난이도마다 시드 1~{SEEDS}로 판을 만든다 (지금 값: rules.ts CONFIGS, SPEC Q128). 판을 누르면
        그 시드로 플레이한다.
      </p>
      <div className="flex flex-col gap-1 text-xs text-white/70">
        {DIFFICULTIES.map((d) => {
          const c = CONFIGS[d];
          return (
            <span key={d}>
              {NAMES[d]}: 목표 {c.cells}칸, 조각{" "}
              {c.pieces[0] === c.pieces[1] ? c.pieces[0] : `${c.pieces[0]}~${c.pieces[1]}`}개(
              {c.pieceSize[0]}~{c.pieceSize[1]}칸), 정답 {c.maxSolutions}개 이하, 틀 사각형{" "}
              {c.squareSize}×{c.squareSize}·삼각형 한 변 {c.triSize}, 삼각형 {c.triPct}%, 다시
              만들기 최대 {c.maxTries}번
            </span>
          );
        })}
      </div>
      {groups === null ? (
        <p data-testid="shape-fit-measuring">재는 중…</p>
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
            정답 보기 (판 위에 정답 배치를 색칠)
          </label>
          {groups.map((g) => (
            <section key={`${g.difficulty}-${g.kind}`} className="flex flex-col gap-2">
              <h2 className="text-lg font-bold">
                {NAMES[g.difficulty]} · {NAMES[g.kind]} (처음 {SHOWN}개)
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
