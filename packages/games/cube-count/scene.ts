// 큐브세기 씬 (M5-2). 캔버스 안에는 도는 큐브 더미·입력칸·숫자패드만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 큐브는 이미지 없이 그린다: 프레임마다 꼭짓점을 세로축으로 돌리고 → 아이소메트릭 높이(약 35.26°)로
// 투영하고 → 큐브 중심의 깊이로 정렬해 → 보이는 면을 다각형으로 칠한다 (RESEARCH "큐브 세기" 결론).
// 높이는 rules.ts의 보임 판정(VIEW_DIRS)과 같은 약속이다. 여기는 화면용이라 Math.sin·cos를 써도 된다.
//
// 입력칸·숫자패드는 구구단과 함께 쓰는 공용 UI다 (../_ui/numpad.ts, ADR-19).
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { createNumpad, PAD_TOP, type Numpad } from "../_ui/numpad";
import { manifest } from "./manifest";
import { type CubeCountPuzzle, MAX_ANSWER, rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 한 바퀴 도는 시간 (docs/GAMES.md, 임시값) */
const LAP_MS = 6000;

/** 올려다보는 높이 = 아이소메트릭 (rules.ts VIEW_DIRS와 같다) */
const ELEV = Math.atan(1 / Math.SQRT2);
const SIN_E = Math.sin(ELEV);
const COS_E = Math.cos(ELEV);

/** 입력칸: 숫자패드 바로 위 */
const BOX = { x: W / 2, y: PAD_TOP - 100, w: 360, h: 130 };
/** 큐브 더미를 그리는 영역 (입력칸 위) */
const STAGE = { top: 50, bottom: BOX.y - BOX.h / 2 - 40, width: 600 };

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색"). 편 가르기와 같은 톤 */
  bg: SCENE_UI.bg[manifest.stage],
  floor: 0xd8cfba,
  floorLine: 0xb9ae95,
  /** 큐브 세 면: 윗면이 가장 밝다 (palette blue 계열) */
  top: 0x8cbcff,
  sideA: 0x3d8bff,
  sideB: 0x2a62b8,
  edge: 0x1f2433,
};

type Vec3 = [number, number, number];

/** 큐브 면: 바깥 방향(x·y 축, 위)과 꼭짓점 네 개 (큐브 원점 기준) */
const FACES: { normal: [number, number]; top: boolean; corners: Vec3[] }[] = [
  {
    normal: [0, 0],
    top: true,
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
  },
  {
    normal: [1, 0],
    top: false,
    corners: [
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
      [1, 0, 1],
    ],
  },
  {
    normal: [-1, 0],
    top: false,
    corners: [
      [0, 0, 0],
      [0, 1, 0],
      [0, 1, 1],
      [0, 0, 1],
    ],
  },
  {
    normal: [0, 1],
    top: false,
    corners: [
      [0, 1, 0],
      [1, 1, 0],
      [1, 1, 1],
      [0, 1, 1],
    ],
  },
  {
    normal: [0, -1],
    top: false,
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  },
];

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class CubeCountScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: CubeCountPuzzle[] = [];
      /** 지금 푸는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      /** 지금 문제를 보여 주기 시작한 시각 (scene time). 시작 각도에서부터 돈다 */
      private shownAt = 0;
      private stage!: Phaser.GameObjects.Graphics;
      private numpad!: Numpad;
      /** 1칸 = 몇 px, 더미 가운데의 화면 위치 (난이도마다 정해진다) */
      private unit = 1;
      private center = { x: W / 2, y: 0 };

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.fitStage();
        this.stage = this.add.graphics();
        this.numpad = createNumpad(this, {
          maxDigits: String(MAX_ANSWER).length,
          box: BOX,
          onSubmit: (value) => this.submit(value),
        });
        this.shownAt = this.time.now;
      }

      /**
       * 격자가 어느 각도로 돌아도 STAGE 안에 들어가는 배율과 가운데.
       * 가로는 격자 대각선, 세로는 바닥 대각선의 투영 + 최대 높이를 넣는다
       */
      private fitStage() {
        const r = (this.cfg.size * Math.SQRT2) / 2;
        const tall = 2 * r * SIN_E + this.cfg.maxHeight * COS_E;
        this.unit = Math.min(STAGE.width / (2 * r), (STAGE.bottom - STAGE.top) / tall);
        // 화면 y 범위는 (-r·sin − 높이·cos) ~ (r·sin). 그 가운데를 STAGE 가운데에 맞춘다
        const mid = (STAGE.top + STAGE.bottom) / 2;
        this.center = { x: W / 2, y: mid + (this.cfg.maxHeight * COS_E * this.unit) / 2 };
      }

      // ── 문제 ────────────────────────────────────────────

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): CubeCountPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      /**
       * 제출. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 보내는 쪽도 문제당 한 번만 보내고 바로 다음 문제로 넘어간다.
       * 정답 여부는 같은 check로 바로 보여 준다 (표시용, 점수는 서버가 정한다 — SPEC M10-6)
       */
      private submit(value: number) {
        const q = this.q;
        const correct = rules.check(this.puzzleAt(q), value);
        ctx.net.send({ q, a: value });
        this.q += 1;
        this.shownAt = this.time.now;
        this.numpad.showResult(correct);
        ctx.sound?.play(correct ? "correct" : "wrong");
        ctx.events.emit("feedback", { q, correct });
      }

      override update() {
        this.numpad.handleKeys(ctx.input.read().keys ?? []);
        this.numpad.update();
        const p = this.puzzleAt(this.q);
        const deg = p.startDeg + ((this.time.now - this.shownAt) / LAP_MS) * 360;
        this.drawPile(p, (deg * Math.PI) / 180);
      }

      // ── 그리기 ──────────────────────────────────────────

      /** 격자 좌표(가운데 기준) → 화면. 세로축으로 angle만큼 돌린 뒤 아이소메트릭으로 투영한다 */
      private project(x: number, y: number, z: number, cos: number, sin: number) {
        const rx = x * cos - y * sin;
        const ry = x * sin + y * cos;
        return new Phaser.Math.Vector2(
          this.center.x + rx * this.unit,
          this.center.y + (ry * SIN_E - z * COS_E) * this.unit,
        );
      }

      /** 보는 쪽으로 가까운 정도 (클수록 앞). project와 같은 회전 */
      private depthOf(x: number, y: number, z: number, cos: number, sin: number) {
        return (x * sin + y * cos) * COS_E + z * SIN_E;
      }

      private drawPile(p: CubeCountPuzzle, angle: number) {
        const g = this.stage.clear();
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const half = p.size / 2;
        const heightAt = (x: number, y: number) =>
          x < 0 || y < 0 || x >= p.size || y >= p.size ? 0 : p.heights[y * p.size + x]!;

        // 바닥 격자 (빈 칸이 보이게)
        g.lineStyle(2, COLORS.floorLine, 1);
        for (let y = 0; y < p.size; y++) {
          for (let x = 0; x < p.size; x++) {
            const pts = [
              [x, y],
              [x + 1, y],
              [x + 1, y + 1],
              [x, y + 1],
            ].map(([cx, cy]) => this.project(cx! - half, cy! - half, 0, cos, sin));
            g.fillStyle(COLORS.floor, 1);
            g.fillPoints(pts, true);
            g.strokePoints(pts, true);
          }
        }

        // 큐브를 먼 것부터 (중심 깊이 오름차순). 같은 크기 축 정렬 큐브라 중심 깊이 순서로 가려짐이 맞다
        const cubes: { x: number; y: number; z: number; depth: number }[] = [];
        for (let y = 0; y < p.size; y++) {
          for (let x = 0; x < p.size; x++) {
            for (let z = 0; z < heightAt(x, y); z++) {
              const depth = this.depthOf(x + 0.5 - half, y + 0.5 - half, z + 0.5, cos, sin);
              cubes.push({ x, y, z, depth });
            }
          }
        }
        cubes.sort((a, b) => a.depth - b.depth);

        g.lineStyle(3, COLORS.edge, 1);
        for (const cube of cubes) {
          for (const face of FACES) {
            if (face.top) {
              // 위에 큐브가 있으면 윗면은 가려진다
              if (cube.z + 1 < heightAt(cube.x, cube.y)) continue;
            } else {
              // 보는 쪽을 향하지 않는 옆면, 옆 칸 큐브에 붙은 옆면은 그리지 않는다
              const [nx, ny] = face.normal;
              if (nx * sin + ny * cos <= 0) continue;
              if (heightAt(cube.x + nx, cube.y + ny) > cube.z) continue;
            }
            const pts = face.corners.map(([cx, cy, cz]) =>
              this.project(cube.x + cx - half, cube.y + cy - half, cube.z + cz, cos, sin),
            );
            g.fillStyle(this.faceColor(face.normal, face.top), 1);
            g.fillPoints(pts, true);
            g.strokePoints(pts, true);
          }
        }
      }

      /** 윗면은 밝게, 옆면은 x축 면과 y축 면을 다른 명암으로 (돌아도 면끼리 구분된다) */
      private faceColor(normal: [number, number], top: boolean): number {
        if (top) return COLORS.top;
        return normal[0] !== 0 ? COLORS.sideA : COLORS.sideB;
      }
    },
};
