// 도형 맞추기 씬 (SPEC M5-93, docs/GAMES.md "도형 맞추기"). 판(목표 모양)과 보관함의 조각만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버와 같은 시드로 rules.board가 만든다. 놓기·빼기를 { q, a: { p, r, x, y } | { p, out: true } }로 보내고
// 같은 rules.move로 바로 반영해 그린다. 보관함에서 돌리는 것은 보내지 않는다 (판에 놓을 때 방향을 함께 보낸다).
// 배치·붙을 자리 계산은 layout.ts (E2E와 같은 함수).
//
// 조작: 조각을 누른 채 움직이면 끌기. 움직이지 않고 떼면 보관함 조각은 시계 방향으로 돌고, 판 위 조각은 보관함으로 빠진다.
//   - 보관함 조각도 판과 같은 크기라 끌어도 크기가 바뀌지 않는다 (2026-12-10 사용자 결정, layout.ts). 터치면 손가락에 가리지 않게 조금 위에 띄운다. 붙을 자리는 미리 보여주지 않는다 (Q127)
//   - 판에 놓으면 가까운 맞는 자리에 붙는다. 맞는 자리가 없으면 원래 자리로 돌아간다
//   - 판 위 조각을 보관함 쪽에 놓으면 뺀다
//   - 판 위 조각을 누르면 놓인 방향 그대로 보관함으로 빠진다. 판 위에서는 돌지 않는다 (2026-12-10 사용자 결정)
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, STICKER, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { type Cell, turn } from "./grid";
import {
  boardLayout,
  type BoardLayout,
  placedPivot,
  type Point,
  pivotOf,
  slotCenter,
  slotRect,
  snap,
  W,
} from "./layout";
import { manifest } from "./manifest";
import { gridOf, type Placement, rules, type ShapeFitBoard, type ShapeFitPlay } from "./rules";

/** 누른 뒤 이만큼(px, 디자인 해상도) 움직이면 끌기 */
const DRAG_PX = 12;
/** 터치로 끌 때 조각을 손가락 위로 띄우는 거리 (px) */
const LIFT_PX = 90;
const SPIN_MS = 110;
const DEPTH = { tray: 5, placed: 10, drag: 100, text: 200 };
/** 다 채운 뒤 글자: 조각이 모두 판에 있어 비어 있는 보관함 가운데에서 위아래로 */
const DONE = { y: -56, subY: 22, waitY: 80 };

/** "#rrggbb" → 0xrrggbb */
const hex = (c: string) => Number.parseInt(c.slice(1), 16);

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  board: 0xf7eed9,
  grid: 0xd9c8a4,
  ink: hex(STICKER.outline),
  tray: 0xefe6d2,
  /** 조각 색 (조각 번호 순). 모양으로도 구분되므로 색만으로 구분하지 않는다 */
  pieces: [0xe24b4a, 0x3b6fd8, 0xf2b631, 0x2fa36b, 0xf07c2a, 0x8a5bd6, 0x1fa3b8],
};
const TEXT = { ink: "#1f2433", done: "#0f6e56", rim: STICKER.rim };

interface Drag {
  p: number;
  from: "tray" | "board";
  down: Point;
  /** 누른 점에서 조각 기준점까지 */
  grab: Point;
  moved: boolean;
  touch: boolean;
}

/** 볼록 다각형 안에 점이 있나 (꼭짓점 순서와 상관없이) */
function inside(pts: readonly Point[], pt: Point): boolean {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const cross = (b.x - a.x) * (pt.y - a.y) - (b.y - a.y) * (pt.x - a.x);
    if (cross === 0) continue;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** 다각형 칠·선 (Phaser의 fillPoints는 Vector2만 받아 경로로 그린다) */
function polygon(g: Phaser.GameObjects.Graphics, pts: readonly Point[], fill: boolean) {
  g.beginPath();
  g.moveTo(pts[0]!.x, pts[0]!.y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i]!.x, pts[i]!.y);
  g.closePath();
  if (fill) g.fillPath();
  else g.strokePath();
}

function darken(color: number, k: number): number {
  const r = Math.round(((color >> 16) & 255) * k);
  const g = Math.round(((color >> 8) & 255) * k);
  const b = Math.round((color & 255) * k);
  return (r << 16) | (g << 8) | b;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class ShapeFitScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board: ShapeFitBoard = rules.board(createRng(ctx.seed), this.cfg);
      private grid = gridOf(this.board);
      private L: BoardLayout = boardLayout(this.board);
      /** 화면이 아는 내 상태 (서버와 같은 rules.move로 바꾼다) */
      private play: ShapeFitPlay = rules.start(this.board);
      /** 플레이 시작 (performance.now 기준). 마감 뒤에는 보내지 않는다 */
      private start = ctx.startedAt ?? performance.now();
      // 오늘의 도전은 manifest와 다른 제한시간을 넘긴다 (GameSceneContext.durationSec)
      private durationMs = (ctx.durationSec ?? manifest.durationSec) * 1000;
      /** 지금까지 보낸 수 (서버는 q가 이것과 같을 때만 받는다, SPEC Q46) */
      private q = 0;
      /** 보관함에 있는 조각의 방향 (판에 놓인 조각은 play.at의 방향) */
      private trayRot: number[] = this.board.pieces.map(() => 0);
      private boxes: Phaser.GameObjects.Container[] = [];
      /** 조각마다 회전 연출 트윈 */
      private spins: (Phaser.Tweens.Tween | null)[] = [];
      private gfx: Phaser.GameObjects.Graphics[] = [];
      private drag: Drag | null = null;
      private doneText!: Phaser.GameObjects.Text;
      private doneSub!: Phaser.GameObjects.Text;
      private waitText!: Phaser.GameObjects.Text;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.drawTray();
        this.drawBoard();
        this.board.pieces.forEach((_, p) => {
          const g = this.add.graphics();
          this.gfx.push(g);
          this.boxes.push(this.add.container(0, 0, [g]));
          this.drawPiece(p);
        });
        this.layoutPieces();
        this.buildTexts();
        this.input.on("pointerdown", (ptr: Phaser.Input.Pointer) => this.onDown(ptr));
        this.input.on("pointermove", (ptr: Phaser.Input.Pointer) => this.onMove(ptr));
        this.input.on("pointerup", (ptr: Phaser.Input.Pointer) => this.onUp(ptr));
        this.input.on("pointerupoutside", (ptr: Phaser.Input.Pointer) => this.onUp(ptr));
        this.emitTray();
      }

      // ── 조작 ─────────────────────────────────────────

      /** 마감 전이고 아직 다 채우지 않았나 */
      private canAct(): boolean {
        if (this.play.doneAt !== null) return false;
        return performance.now() - this.start < this.durationMs;
      }

      private rotOf(p: number): number {
        return this.play.at[p]?.[0] ?? this.trayRot[p]!;
      }

      private onDown(ptr: Phaser.Input.Pointer) {
        if (this.drag || !this.canAct()) return;
        const pt = { x: ptr.x, y: ptr.y };
        const count = this.board.pieces.length;
        // 판 위 조각이 먼저 (보관함과 겹치지 않지만 끌던 조각이 판 위에 있을 수 있다)
        for (let p = count - 1; p >= 0; p--) {
          const pl = this.play.at[p];
          if (!pl || !this.hitPlaced(p, pl, pt)) continue;
          const pv = placedPivot(this.board, this.L, p, pl);
          this.drag = {
            p,
            from: "board",
            down: pt,
            grab: { x: pv.x - pt.x, y: pv.y - pt.y },
            moved: false,
            touch: ptr.wasTouch,
          };
          return;
        }
        for (let p = 0; p < count; p++) {
          if (this.play.at[p]) continue;
          const r = slotRect(this.L, p, count);
          if (pt.x < r.x || pt.x > r.x + r.w || pt.y < r.y || pt.y > r.y + r.h) continue;
          this.drag = {
            p,
            from: "tray",
            down: pt,
            grab: { x: 0, y: 0 },
            moved: false,
            touch: ptr.wasTouch,
          };
          return;
        }
      }

      private onMove(ptr: Phaser.Input.Pointer) {
        const d = this.drag;
        if (!d) return;
        if (!d.moved) {
          if (Math.hypot(ptr.x - d.down.x, ptr.y - d.down.y) < DRAG_PX) return;
          if (!this.canAct()) {
            this.drag = null;
            return;
          }
          d.moved = true;
          // 보관함에서 집으면 기준점을 손가락에 맞춘다. 터치면 손가락 위로 띄운다
          if (d.touch) d.grab = { x: d.grab.x, y: d.grab.y - LIFT_PX };
          this.boxes[d.p]!.setDepth(DEPTH.drag);
        }
        this.boxes[d.p]!.setPosition(ptr.x + d.grab.x, ptr.y + d.grab.y);
      }

      private onUp(ptr: Phaser.Input.Pointer) {
        const d = this.drag;
        if (!d) return;
        this.drag = null;
        if (!this.canAct()) {
          this.layoutPieces();
          return;
        }
        if (!d.moved) this.tap(d.p);
        else this.drop(d.p, d.from, { x: ptr.x + d.grab.x, y: ptr.y + d.grab.y });
      }

      /** 누르기: 시계 방향으로 한 번. 판 위 조각은 제자리에서, 안 맞으면 그 방향으로 보관함에 */
      /** 누르기: 보관함 조각은 시계 방향으로 돌고, 판 위 조각은 놓인 방향 그대로 보관함으로 뺀다 */
      private tap(p: number) {
        const pl = this.play.at[p];
        if (pl) {
          this.trayRot[p] = pl[0];
          this.send({ p, out: true });
          this.emitTray();
          this.layoutPieces();
          return;
        }
        this.trayRot[p] = (this.trayRot[p]! + 1) % this.grid.rotations;
        this.emitTray();
        this.drawPiece(p);
        this.spin(p);
      }

      /** 끌어 놓기: 보관함 쪽이면 빼고, 판이면 가까운 맞는 자리, 없으면 원래 자리 */
      private drop(p: number, from: "tray" | "board", pt: Point) {
        const r = this.rotOf(p);
        if (pt.y > this.L.tray.top) {
          if (from === "board") {
            this.trayRot[p] = r;
            this.send({ p, out: true });
            this.emitTray();
          }
        } else {
          const pl = snap(this.board, this.play, this.L, p, r, pt);
          const now = this.play.at[p];
          const same = pl && now && pl[0] === now[0] && pl[1] === now[1] && pl[2] === now[2];
          if (pl && !same) this.send({ p, r: pl[0], x: pl[1], y: pl[2] });
        }
        this.layoutPieces();
      }

      /** 수 하나를 보내고 같은 규칙으로 반영. 받을 수 없는 수(rules.move가 그대로 돌려줌)는 보내지 않는다 */
      private send(
        move: { p: number; r: number; x: number; y: number } | { p: number; out: true },
      ) {
        const atMs = Math.max(0, Math.round(performance.now() - this.start));
        if (atMs >= this.durationMs) return;
        // 채운 시각은 서버가 받은 시각으로 정한다. 화면 글에만 쓰는 값이다
        const next = rules.move(this.board, this.play, move, atMs);
        if (next === this.play) return;
        ctx.net.send({ q: this.q, a: move });
        this.q += 1;
        this.play = next;
        // 화면에는 쓰지 않는다. E2E가 수가 보내졌는지 상태로 확인하는 용도 (sceneEvent("moved"))
        ctx.events.emit("moved", { q: this.q, play: this.play });
        if (this.play.doneAt !== null) {
          this.showDone(this.play.doneAt);
          ctx.sound?.play("correct");
        }
      }

      /** E2E·데모가 보관함 방향을 상태로 확인하는 용도 (보관함 회전은 보내지 않으므로) */
      private emitTray() {
        ctx.events.emit("tray", { rot: [...this.trayRot] });
      }

      private hitPlaced(p: number, pl: Placement, pt: Point): boolean {
        const cells = turn(this.grid, this.board.pieces[p]!, pl[0]).map((c) =>
          this.grid.shift(c, pl[1], pl[2]),
        );
        return cells.some((c) =>
          inside(
            this.grid
              .corners(c)
              .map((q) => ({ x: this.L.ox + q.x * this.L.u, y: this.L.oy + q.y * this.L.u })),
            pt,
          ),
        );
      }

      // ── 그리기 ───────────────────────────────────────

      /** 조각 p를 지금 방향으로 다시 그린다. 기준점(칸 가운데 평균)이 원점, 칸 한 변은 판 크기 */
      private drawPiece(p: number) {
        const cells = turn(this.grid, this.board.pieces[p]!, this.rotOf(p));
        const pv = pivotOf(this.grid, cells);
        const u = this.L.u;
        const polys = cells.map((c: Cell) =>
          this.grid.corners(c).map((q) => ({ x: (q.x - pv.x) * u, y: (q.y - pv.y) * u })),
        );
        const color = COLORS.pieces[p % COLORS.pieces.length]!;
        const g = this.gfx[p]!.clear();
        // 외곽선 → 칠 → 칸 경계 (안쪽 외곽선은 칠에 덮여 바깥 둘레만 남는다)
        g.lineStyle(Math.max(4, u * 0.08), COLORS.ink, 1);
        for (const poly of polys) polygon(g, poly, false);
        g.fillStyle(color, 1);
        for (const poly of polys) polygon(g, poly, true);
        g.lineStyle(Math.max(1.5, u * 0.025), darken(color, 0.7), 0.9);
        for (const poly of polys) polygon(g, poly, false);
      }

      /** 조각을 제자리에: 판에 놓인 조각은 판 위치, 아니면 보관함 칸 (끌고 있는 조각은 그대로) */
      private layoutPieces() {
        const count = this.board.pieces.length;
        this.board.pieces.forEach((_, p) => {
          if (this.drag?.p === p && this.drag.moved) return;
          const box = this.boxes[p]!;
          const pl = this.play.at[p];
          if (pl) {
            const pv = placedPivot(this.board, this.L, p, pl);
            box.setPosition(pv.x, pv.y).setDepth(DEPTH.placed);
          } else {
            const c = slotCenter(this.L, p, count);
            box.setPosition(c.x, c.y).setDepth(DEPTH.tray);
          }
        });
      }

      /** 돈 조각을 한 칸 전 각도에서 0도로 돌린다 (연출일 뿐이라 연타를 막지 않는다) */
      private spin(p: number) {
        const box = this.boxes[p]!;
        this.spins[p]?.stop();
        box.setAngle(-360 / this.grid.rotations);
        this.spins[p] = this.tweens.add({
          targets: box,
          angle: 0,
          duration: SPIN_MS,
          ease: "Quad.Out",
        });
      }

      /** 목표 모양: 바깥 둘레 굵은 선 + 칸 경계 옅은 선 (한 번만) */
      private drawBoard() {
        const g = this.add.graphics();
        const { u, ox, oy } = this.L;
        const polys = this.board.target.map((c) =>
          this.grid.corners(c).map((q) => ({ x: ox + q.x * u, y: oy + q.y * u })),
        );
        g.lineStyle(Math.max(6, u * 0.1), COLORS.ink, 1);
        for (const poly of polys) polygon(g, poly, false);
        g.fillStyle(COLORS.board, 1);
        for (const poly of polys) polygon(g, poly, true);
        g.lineStyle(2, COLORS.grid, 1);
        for (const poly of polys) polygon(g, poly, false);
      }

      /** 보관함 바탕 (한 번만) */
      private drawTray() {
        this.add
          .graphics()
          .fillStyle(COLORS.tray, 1)
          .fillRoundedRect(
            this.L.tray.left,
            this.L.tray.top,
            this.L.tray.right - this.L.tray.left,
            this.L.tray.bottom - this.L.tray.top,
            24,
          );
      }

      private buildTexts() {
        const cy = (this.L.tray.top + this.L.tray.bottom) / 2;
        const style = (size: number, color: string): Phaser.Types.GameObjects.Text.TextStyle => ({
          fontFamily: "sans-serif",
          fontSize: `${size}px`,
          fontStyle: "bold",
          color,
          stroke: TEXT.rim,
          strokeThickness: 8,
        });
        this.doneText = this.add
          .text(W / 2, cy + DONE.y, ctx.t("done"), style(80, TEXT.done))
          .setOrigin(0.5)
          .setDepth(DEPTH.text)
          .setVisible(false);
        this.doneSub = this.add
          .text(W / 2, cy + DONE.subY, "", style(44, TEXT.ink))
          .setOrigin(0.5)
          .setDepth(DEPTH.text)
          .setVisible(false);
        this.waitText = this.add
          .text(W / 2, cy + DONE.waitY, ctx.t("waiting"), style(30, TEXT.ink))
          .setOrigin(0.5)
          .setDepth(DEPTH.text)
          .setVisible(false);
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
    },
};
