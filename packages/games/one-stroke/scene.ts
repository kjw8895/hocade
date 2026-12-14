// 한붓그리기 씬 (SPEC M5-96, docs/GAMES.md "한붓그리기" 화면). 판과 줄만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버와 같은 시드로 rules.board가 만든다. 그리는 중인 줄은 이 씬만 갖고(tapCell·dragCell·stepDir),
// 모든 칸을 지나는 순간 { q: 0, a: { path } }를 한 번 보낸다 (SPEC Q133). 같은 rules.move로 바로 반영해 "완성!"을 띄운다.
// 그림 (2026-12-11 대화 시안): 모래색 바탕, 빈칸은 크림, 막힌 칸은 남색 패널색, 줄은 플레이어 색 굵은 선,
// 시작 칸은 플레이어 색 원에 흰 테두리, 줄 끝은 흰 점. 끝 칸이 정해진 판(매우 어려움)은 끝 칸에 플레이어 색 고리
import type { Dir, GameScene, GameSceneContext } from "@hocade/shared";
import { PLAYER_COLORS, SCENE_UI, STICKER, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import {
  dragCell,
  openCount,
  rules,
  stepDir,
  tapCell,
  type OneStrokeBoard,
  type OneStrokePlay,
} from "./rules";

/** 디자인 해상도 720×960 (manifest.stageAspect "3:4", ADR-49) */
const W = 720;
/** 판 영역. 칸 크기는 정수로 내린다 */
const BOARD = { maxSize: 600, top: 240 };
/** 칸 안쪽 여백·모서리 (칸에 대한 비율) */
const CELL = { inset: 0.04, radius: 0.14 };
/** 줄 굵기, 시작 원, 줄 끝 점, 끝 칸 고리 굵기 (칸에 대한 비율) */
const LINE = { width: 0.34, start: 0.27, rim: 0.05, head: 0.12, goal: 0.08 };
/** 끌 때 칸 가운데에서 이 비율 안에 들어와야 그 칸으로 본다 (대각선으로 스칠 때 옆 칸을 잡지 않게) */
const DRAG_RADIUS = 0.42;
/** 판 위 글 (완성) */
const DONE = { y: 78, subY: 150, waitY: 200 };
/** 판 아래 진행 글 (판 아래 끝에서) */
const PROGRESS_GAP = 52;

/** "#rrggbb" → 0xrrggbb */
const hex = (c: string) => Number.parseInt(c.slice(1), 16);

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  open: 0xf8f4ea,
  openLine: 0xd8d1bd,
  blocked: SCENE_UI.button.panel,
  rim: 0xffffff,
};
const TEXT = { ink: "#1f2433", rim: STICKER.rim };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class OneStrokeScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board: OneStrokeBoard = rules.board(createRng(ctx.seed), this.cfg);
      private total = openCount(this.board);
      /** 서버와 같은 rules.move로 바꾸는 내 상태 (완성 줄을 보내면 doneAt이 생긴다) */
      private play: OneStrokePlay = rules.start();
      /** 그리는 중인 줄 (시작 칸부터) */
      private path: number[] = [this.board.start];
      private color = PLAYER_COLORS[ctx.players.find((p) => p.id === ctx.me)?.index ?? 0]!;
      /** 플레이 시작 (performance.now 기준). 마감 뒤 입력은 받지 않는다 */
      private start = ctx.startedAt ?? performance.now();
      // 오늘의 도전은 manifest와 다른 제한시간을 넘긴다 (GameSceneContext.durationSec)
      private durationMs = (ctx.durationSec ?? manifest.durationSec) * 1000;
      private cell = 0;
      private left = 0;
      private dragging = false;
      /** 끄는 중 마지막으로 본 포인터 위치 (빠르게 끌어 건너뛴 칸을 메우는 데 쓴다) */
      private last: { x: number; y: number } | null = null;
      private line!: Phaser.GameObjects.Graphics;
      private progress!: Phaser.GameObjects.Text;
      private doneText!: Phaser.GameObjects.Text;
      private doneSub!: Phaser.GameObjects.Text;
      private waitText!: Phaser.GameObjects.Text;

      constructor() {
        super(manifest.id);
      }

      create() {
        const n = this.board.n;
        this.cell = Math.floor(BOARD.maxSize / n);
        const size = this.cell * n;
        this.left = Math.round((W - size) / 2);
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.drawCells();
        this.line = this.add.graphics();
        this.buildTexts(size);
        this.add
          .zone(this.left, BOARD.top, size, size)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", (p: Phaser.Input.Pointer) => this.down(p.x, p.y));
        this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
          if (this.dragging && p.isDown) this.drag(p.x, p.y);
        });
        const up = () => {
          this.dragging = false;
          this.last = null;
        };
        this.input.on("pointerup", up);
        this.input.on("pointerupoutside", up);
        this.redraw();
      }

      override update() {
        for (const dir of ctx.input.read().dirs ?? []) this.key(dir);
      }

      // ── 입력 ─────────────────────────────────────────

      /** 더 그을 수 있나: 완성 전이고 마감 전 */
      private open(): boolean {
        if (this.play.doneAt !== null) return false;
        return performance.now() - this.start < this.durationMs;
      }

      /** 디자인 좌표 → 칸 번호 (판 밖이면 -1). strict면 칸 가운데 가까이일 때만 */
      private cellAt(x: number, y: number, strict: boolean): number {
        const n = this.board.n;
        const col = Math.floor((x - this.left) / this.cell);
        const row = Math.floor((y - BOARD.top) / this.cell);
        if (col < 0 || row < 0 || col >= n || row >= n) return -1;
        if (strict) {
          const cx = this.left + (col + 0.5) * this.cell;
          const cy = BOARD.top + (row + 0.5) * this.cell;
          if (Math.hypot(x - cx, y - cy) > this.cell * DRAG_RADIUS) return -1;
        }
        return row * n + col;
      }

      private down(x: number, y: number) {
        if (!this.open()) return;
        this.dragging = true;
        this.last = { x, y };
        const cell = this.cellAt(x, y, false);
        if (cell >= 0) this.change(tapCell(this.board, this.path, cell));
      }

      /** 지난 위치에서 지금 위치까지 칸 크기의 1/4 간격으로 짚어 가며 잇는다 (빠르게 끌어도 칸을 건너뛰지 않게) */
      private drag(x: number, y: number) {
        if (!this.open()) return;
        const from = this.last ?? { x, y };
        const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / (this.cell / 4)));
        let path = this.path;
        for (let i = 1; i <= steps; i++) {
          const cell = this.cellAt(
            from.x + ((x - from.x) * i) / steps,
            from.y + ((y - from.y) * i) / steps,
            true,
          );
          if (cell >= 0) path = dragCell(this.board, path, cell);
        }
        this.last = { x, y };
        this.change(path);
      }

      private key(dir: Dir) {
        if (!this.open()) return;
        this.change(stepDir(this.board, this.path, dir));
      }

      /** 줄이 바뀌면 다시 그리고, 모든 칸을 지났으면 완성 줄을 보낸다 */
      private change(path: number[]) {
        if (path === this.path) return;
        this.path = path;
        // 화면에는 쓰지 않는다. E2E가 그리는 중인 줄을 상태로 확인하는 용도 (sceneEvent("path"))
        ctx.events.emit("path", path);
        if (path.length === this.total) this.finish();
        this.redraw();
      }

      private finish() {
        const atMs = Math.max(0, Math.round(performance.now() - this.start));
        ctx.net.send({ q: 0, a: { path: this.path } });
        // 완성 시각은 서버가 받은 시각으로 정한다. 화면 글에만 쓰는 값이다
        this.play = rules.move(this.board, this.play, { path: this.path }, atMs);
        ctx.events.emit("moved", { q: 1, play: this.play });
        this.dragging = false;
        if (this.play.doneAt !== null) {
          this.showDone(this.play.doneAt);
          ctx.sound?.play("correct");
        }
      }

      private showDone(doneAt: number) {
        const time = (Math.floor(doneAt / 10) / 100).toFixed(2);
        this.doneText.setVisible(true);
        this.doneSub.setText(ctx.t("doneSub", { time })).setVisible(true);
        this.waitText.setVisible(ctx.players.length > 1);
        this.tweens.add({
          targets: this.doneText,
          scale: { from: 0.6, to: 1 },
          duration: 220,
          ease: "Back.Out",
        });
      }

      // ── 그리기 ───────────────────────────────────────

      private buildTexts(size: number) {
        const style = (px: number, color: string): Phaser.Types.GameObjects.Text.TextStyle => ({
          fontFamily: "sans-serif",
          fontSize: `${px}px`,
          fontStyle: "bold",
          color,
          stroke: TEXT.rim,
          strokeThickness: 8,
        });
        this.doneText = this.add
          .text(W / 2, DONE.y, ctx.t("done"), style(80, this.color.shade))
          .setOrigin(0.5)
          .setVisible(false);
        this.doneSub = this.add
          .text(W / 2, DONE.subY, "", style(44, TEXT.ink))
          .setOrigin(0.5)
          .setVisible(false);
        this.waitText = this.add
          .text(W / 2, DONE.waitY, ctx.t("waiting"), style(30, TEXT.ink))
          .setOrigin(0.5)
          .setVisible(false);
        this.progress = this.add
          .text(W / 2, BOARD.top + size + PROGRESS_GAP, "", style(34, TEXT.ink))
          .setOrigin(0.5);
      }

      /** 칸 바탕 (한 번만) */
      private drawCells() {
        const g = this.add.graphics();
        const { n } = this.board;
        const c = this.cell;
        const inset = Math.round(c * CELL.inset);
        const blocked = new Set(this.board.blocked);
        for (let k = 0; k < n * n; k++) {
          const x = this.left + (k % n) * c + inset;
          const y = BOARD.top + Math.floor(k / n) * c + inset;
          const s = c - inset * 2;
          if (blocked.has(k)) {
            g.fillStyle(COLORS.blocked, 1).fillRoundedRect(x, y, s, s, c * CELL.radius);
          } else {
            g.fillStyle(COLORS.open, 1)
              .fillRoundedRect(x, y, s, s, c * CELL.radius)
              .lineStyle(3, COLORS.openLine, 1)
              .strokeRoundedRect(x, y, s, s, c * CELL.radius);
          }
        }
        // 끝 칸 고리 (줄이 닿으면 줄이 덮는다)
        if (this.board.end !== null) {
          const p = this.center(this.board.end);
          g.lineStyle(c * LINE.goal, hex(this.color.fill), 1).strokeCircle(
            p.x,
            p.y,
            c * LINE.start,
          );
        }
      }

      private center(k: number) {
        const n = this.board.n;
        return {
          x: this.left + ((k % n) + 0.5) * this.cell,
          y: BOARD.top + (Math.floor(k / n) + 0.5) * this.cell,
        };
      }

      /** 줄·시작 원·줄 끝 점과 진행 글 (줄이 바뀔 때마다) */
      private redraw() {
        const g = this.line.clear();
        const c = this.cell;
        const fill = hex(this.color.fill);
        const w = c * LINE.width;
        g.fillStyle(fill, 1);
        // 마디마다 원을 그려 꺾이는 곳을 둥글게 잇는다 (Graphics 굵은 선은 이음새가 각진다)
        for (let i = 0; i < this.path.length; i++) {
          const p = this.center(this.path[i]!);
          g.fillCircle(p.x, p.y, w / 2);
          if (i === 0) continue;
          const q = this.center(this.path[i - 1]!);
          g.fillRect(
            Math.min(p.x, q.x) - (p.x === q.x ? w / 2 : 0),
            Math.min(p.y, q.y) - (p.y === q.y ? w / 2 : 0),
            p.x === q.x ? w : Math.abs(p.x - q.x),
            p.y === q.y ? w : Math.abs(p.y - q.y),
          );
        }
        const s = this.center(this.board.start);
        g.fillStyle(COLORS.rim, 1).fillCircle(s.x, s.y, c * (LINE.start + LINE.rim));
        g.fillStyle(fill, 1).fillCircle(s.x, s.y, c * LINE.start);
        if (this.path.length > 1) {
          const h = this.center(this.path[this.path.length - 1]!);
          g.fillStyle(COLORS.rim, 1).fillCircle(h.x, h.y, c * LINE.head);
        }
        this.progress.setText(
          ctx.t("progress", { done: String(this.path.length), total: String(this.total) }),
        );
      }
    },
};
