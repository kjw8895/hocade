// 파이프 연결 씬 (SPEC M5-90, docs/GAMES.md "파이프 연결" 화면). 판과 시작·끝 관만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버와 같은 시드로 rules.board가 만든다. 누르면 { q, a: { cell } }를 보내고 같은 rules.move로 바로 반영해 그린다.
// 그림 (2026-12-05 시안 확정):
//   - 관은 먹색 외곽선 → 몸통 → 빛 반사 줄을 채운 도형으로 그린다 (굵은 선의 이음새가 거칠어 stroke를 쓰지 않는다).
//     칸 경계에서 1px 겹쳐 그려 맞닿은 칸끼리 틈 없이 이어진다. 꺾임은 사분원 띠
//   - 맞닿아 이어진 경계에는 관을 가로지르는 이음 줄, 안 맞는 끝에는 마개
//   - 물이 닿은 관은 초록, 빈 관은 회색. 시작 관·끝 관은 늘 초록
//   - 누른 칸은 0.11초 동안 -90도에서 0도로 돈다. 연출일 뿐이라 연타를 막지 않는다
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, STICKER, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import {
  DOWN,
  LEFT,
  RIGHT,
  SIDES,
  UP,
  flow,
  rules,
  type PipeConnectBoard,
  type PipeConnectPlay,
} from "./rules";

/** 디자인 해상도 720×960 (manifest.stageAspect "3:4", ADR-49) */
const W = 720;
/** 판 영역: 왼쪽·오른쪽에 시작·끝 관이 들어갈 여백을 둔다. 칸 크기는 정수로 내려 칸 사이 틈을 없앤다 */
const BOARD = { maxSize: 640, top: 230 };
/** 판 테두리 (판 바깥으로 두르는 여백·선 두께) */
const FRAME = { pad: 6, line: 6, radius: 18 };
/** 칸에 대한 비율: 관 몸통 굵기, 외곽선(한쪽), 빛 반사 줄 굵기 */
const PIPE = { body: 0.46, outline: 0.05, shine: 0.2 };
/** 마개 (칸에 대한 비율): 관보다 넓게, 칸 가장자리 안쪽에 */
const CAP = { over: 0.16, depth: 0.12, line: 0.05 };
/** 이음 줄 (칸에 대한 비율) */
const JOINT = { width: 0.05, alpha: 0.28 };
const SPIN_MS = 110;
/** 이었을 때 글 (판 위 여백) */
const DONE = { y: 78, subY: 150, waitY: 196 };

/** "#rrggbb" → 0xrrggbb */
const hex = (c: string) => Number.parseInt(c.slice(1), 16);

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  board: 0xf7eed9,
  grid: 0xe6d7b6,
  ink: hex(STICKER.outline),
  empty: { body: 0xd8d0bf, shine: 0xf3eee3 },
  water: { body: 0x1d9e75, shine: 0x8fdcc0 },
};
const TEXT = { ink: "#1f2433", water: "#0f6e56", rim: STICKER.rim };

type Tone = (typeof COLORS)["empty"];

interface Tile {
  box: Phaser.GameObjects.Container;
  g: Phaser.GameObjects.Graphics;
}

/** 구멍 비트 → 그 방향 단위 벡터 (화면 좌표, y 아래 +) */
const VEC: Record<number, { x: number; y: number }> = {
  [UP]: { x: 0, y: -1 },
  [RIGHT]: { x: 1, y: 0 },
  [DOWN]: { x: 0, y: 1 },
  [LEFT]: { x: -1, y: 0 },
};
const bitsOf = (mask: number) => [UP, RIGHT, DOWN, LEFT].filter((b) => mask & b);
const opposite = (bit: number) => SIDES.find((s) => s.bit === bit)!.opp;

/**
 * 칸 가운데를 원점으로 관 하나를 그린다 (c = 칸 크기). 층마다 width만 바꿔 같은 모양을 채운다:
 * 직선·세 갈래는 가운데에서 가장자리까지 팔(사각형) + 가운데 원, 꺾임은 두 구멍이 만나는 모서리를 중심으로 한 사분원 띠
 */
function fillShape(g: Phaser.GameObjects.Graphics, mask: number, c: number, width: number) {
  const h = c / 2;
  const half = width / 2;
  const bits = bitsOf(mask);
  const elbow = bits.length === 2 && opposite(bits[0]!) !== bits[1];
  if (elbow) {
    const cx = mask & RIGHT ? h : -h;
    const cy = mask & DOWN ? h : -h;
    // 모서리에서 본 두 끝점의 각도: 위·아래 가장자리 가운데(가로로 칸 쪽), 왼·오른 가장자리 가운데(세로로 칸 쪽)
    const toward = (v: number) => (v > 0 ? Math.PI : 0);
    const a = toward(cx);
    const b = cy < 0 ? Math.PI / 2 : (Math.PI * 3) / 2;
    let start = Math.min(a, b);
    let end = Math.max(a, b);
    if (end - start > Math.PI) [start, end] = [end, start + Math.PI * 2];
    g.beginPath();
    g.arc(cx, cy, h + half, start, end, false);
    g.arc(cx, cy, h - half, end, start, true);
    g.closePath();
    g.fillPath();
    // 두 끝을 칸 경계 너머 1px까지 이어 이웃 칸과 틈이 없게
    for (const bit of bits) arm(g, bit, h - 1, h + 1, half);
    return;
  }
  for (const bit of bits) arm(g, bit, 0, h + 1, half);
  g.fillCircle(0, 0, half);
}

/** 가운데에서 bit 쪽으로 from~to 구간의 팔 (폭 2×half) */
function arm(g: Phaser.GameObjects.Graphics, bit: number, from: number, to: number, half: number) {
  const v = VEC[bit]!;
  if (v.x !== 0) {
    const x0 = v.x > 0 ? from : -to;
    g.fillRect(x0, -half, to - from, half * 2);
  } else {
    const y0 = v.y > 0 ? from : -to;
    g.fillRect(-half, y0, half * 2, to - from);
  }
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class PipeConnectScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board: PipeConnectBoard = rules.board(createRng(ctx.seed), this.cfg);
      /** 화면이 아는 내 상태 (서버와 같은 rules.move로 바꾼다) */
      private play: PipeConnectPlay = rules.start(this.board);
      /** 플레이 시작 (performance.now 기준). 마감 뒤 누른 것은 보내지 않는다 */
      private start = ctx.startedAt ?? performance.now();
      // 오늘의 도전은 manifest와 다른 제한시간을 넘긴다 (GameSceneContext.durationSec)
      private durationMs = (ctx.durationSec ?? manifest.durationSec) * 1000;
      /** 지금까지 보낸 수 (서버는 q가 이것과 같을 때만 받는다, SPEC Q46) */
      private q = 0;
      private cell = 0;
      private left = 0;
      private tiles: Tile[] = [];
      /** 도는 중인 칸 (그동안은 이음 줄을 긋지 않고 마개를 단다) */
      private spinning = new Set<number>();
      private overlay!: Phaser.GameObjects.Graphics;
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
        this.drawFrame(size);
        // 판 밖 관을 칸보다 먼저 그린다: 칸 경계 1px 겹침은 칸 그림이 덮는다
        this.drawPipesOutside(size);
        for (let k = 0; k < n * n; k++) {
          const x = this.left + (k % n) * this.cell + this.cell / 2;
          const y = BOARD.top + Math.floor(k / n) * this.cell + this.cell / 2;
          const g = this.add.graphics();
          this.tiles.push({ box: this.add.container(x, y, [g]), g });
        }
        this.overlay = this.add.graphics();
        this.buildTexts();
        this.add
          .zone(this.left, BOARD.top, size, size)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", (p: Phaser.Input.Pointer) =>
            this.tap(p.x - this.left, p.y - BOARD.top),
          );
        this.redraw();
      }

      // ── 진행 ─────────────────────────────────────────

      private tap(px: number, py: number) {
        if (this.play.doneAt !== null) return;
        const atMs = Math.max(0, Math.round(performance.now() - this.start));
        if (atMs >= this.durationMs) return;
        const n = this.board.n;
        const col = Math.min(n - 1, Math.max(0, Math.floor(px / this.cell)));
        const row = Math.min(n - 1, Math.max(0, Math.floor(py / this.cell)));
        const cell = row * n + col;
        ctx.net.send({ q: this.q, a: { cell } });
        this.q += 1;
        // 이은 시각은 서버가 받은 시각으로 정한다. 화면 글에만 쓰는 값이다
        this.play = rules.move(this.board, this.play, { cell }, atMs);
        // 화면에는 쓰지 않는다. E2E가 수가 보내졌는지 상태로 확인하는 용도 (sceneEvent("moved"))
        ctx.events.emit("moved", { q: this.q, play: this.play });
        this.spin(cell);
        if (this.play.doneAt !== null) {
          this.showDone(this.play.doneAt);
          ctx.sound?.play("correct");
        }
      }

      /** 누른 칸을 -90도에서 0도로 돌린다. 도는 동안 그 칸은 이음 줄 대신 마개를 단다 */
      private spin(cell: number) {
        const box = this.tiles[cell]!.box;
        this.tweens.killTweensOf(box);
        this.spinning.add(cell);
        box.setAngle(-90);
        this.redraw();
        this.tweens.add({
          targets: box,
          angle: 0,
          duration: SPIN_MS,
          ease: "Quad.Out",
          onComplete: () => {
            this.spinning.delete(cell);
            this.redraw();
          },
        });
      }

      private showDone(doneAt: number) {
        const time = (Math.floor(doneAt / 10) / 100).toFixed(2);
        this.doneText.setVisible(true);
        this.doneSub.setText(ctx.t("connectedSub", { time })).setVisible(true);
        this.waitText.setVisible(ctx.players.length > 1);
        this.tweens.add({
          targets: this.doneText,
          scale: { from: 0.6, to: 1 },
          duration: 220,
          ease: "Back.Out",
        });
      }

      // ── 그리기 ───────────────────────────────────────

      private buildTexts() {
        const style = (size: number, color: string): Phaser.Types.GameObjects.Text.TextStyle => ({
          fontFamily: "sans-serif",
          fontSize: `${size}px`,
          fontStyle: "bold",
          color,
          stroke: TEXT.rim,
          strokeThickness: 8,
        });
        this.doneText = this.add
          .text(W / 2, DONE.y, ctx.t("connected"), style(80, TEXT.water))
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
      }

      /** 판 바탕·테두리·옅은 칸 경계선 (한 번만) */
      private drawFrame(size: number) {
        const g = this.add.graphics();
        const p = FRAME.pad;
        g.fillStyle(COLORS.board, 1)
          .fillRoundedRect(this.left - p, BOARD.top - p, size + p * 2, size + p * 2, FRAME.radius)
          .lineStyle(FRAME.line, COLORS.ink, 1)
          .strokeRoundedRect(
            this.left - p,
            BOARD.top - p,
            size + p * 2,
            size + p * 2,
            FRAME.radius,
          );
        g.lineStyle(2, COLORS.grid, 1);
        for (let i = 1; i < this.board.n; i++) {
          const x = this.left + i * this.cell;
          const y = BOARD.top + i * this.cell;
          g.lineBetween(x, BOARD.top, x, BOARD.top + size);
          g.lineBetween(this.left, y, this.left + size, y);
        }
      }

      /** 판 밖 시작 관(왼쪽)·끝 관(오른쪽). 늘 초록 (한 번만) */
      private drawPipesOutside(size: number) {
        const g = this.add.graphics();
        const c = this.cell;
        const body = c * PIPE.body;
        const out = body + c * PIPE.outline * 2;
        const shine = body * PIPE.shine;
        const rows = [
          { y: BOARD.top + this.board.startRow * c + c / 2, x0: 0, x1: this.left + 1 },
          { y: BOARD.top + this.board.endRow * c + c / 2, x0: this.left + size - 1, x1: W },
        ];
        for (const { y, x0, x1 } of rows) {
          g.fillStyle(COLORS.ink, 1).fillRect(x0, y - out / 2, x1 - x0, out);
          g.fillStyle(COLORS.water.body, 1).fillRect(x0, y - body / 2, x1 - x0, body);
          g.fillStyle(COLORS.water.shine, 1).fillRect(x0, y - shine / 2, x1 - x0, shine);
        }
      }

      /** 모든 칸의 관과 이음 줄·마개를 다시 그린다 (수가 하나 들어올 때마다, 칸 25~36개라 부담이 없다) */
      private redraw() {
        const { n } = this.board;
        const cells = this.play.cells;
        const wet = flow(this.board, cells);
        const c = this.cell;
        const body = c * PIPE.body;
        const out = body + c * PIPE.outline * 2;
        const shine = body * PIPE.shine;
        const capW = body + c * CAP.over;
        const capD = c * CAP.depth;
        this.overlay.clear();
        for (let k = 0; k < n * n; k++) {
          const tone: Tone = wet[k] ? COLORS.water : COLORS.empty;
          const g = this.tiles[k]!.g.clear();
          g.fillStyle(COLORS.ink, 1);
          fillShape(g, cells[k]!, c, out);
          g.fillStyle(tone.body, 1);
          fillShape(g, cells[k]!, c, body);
          g.fillStyle(tone.shine, 1);
          fillShape(g, cells[k]!, c, shine);
          for (const bit of bitsOf(cells[k]!)) {
            if (!this.spinning.has(k) && this.joined(k, bit)) {
              this.drawJoint(k, bit, body);
              continue;
            }
            // 마개: 칸 가장자리 안쪽에 관보다 넓은 띠
            const v = VEC[bit]!;
            const h = c / 2;
            const [x, y, w, hh] =
              v.x !== 0
                ? [v.x > 0 ? h - capD : -h, -capW / 2, capD, capW]
                : [-capW / 2, v.y > 0 ? h - capD : -h, capW, capD];
            g.fillStyle(tone.body, 1)
              .fillRoundedRect(x, y, w, hh, 4)
              .lineStyle(c * CAP.line, COLORS.ink, 1)
              .strokeRoundedRect(x, y, w, hh, 4);
          }
        }
      }

      /** k의 bit 쪽 구멍이 맞닿아 이어졌나 (시작 관·끝 관과 이어진 것도 친다) */
      private joined(k: number, bit: number): boolean {
        const { n, startRow, endRow } = this.board;
        const r = Math.floor(k / n);
        const col = k % n;
        if (bit === LEFT && col === 0 && r === startRow) return true;
        if (bit === RIGHT && col === n - 1 && r === endRow) return true;
        const v = VEC[bit]!;
        const nr = r + v.y;
        const nc = col + v.x;
        if (nr < 0 || nr >= n || nc < 0 || nc >= n) return false;
        const nk = nr * n + nc;
        return !this.spinning.has(nk) && (this.play.cells[nk]! & opposite(bit)) !== 0;
      }

      /** 맞닿은 경계에 관을 가로지르는 이음 줄. 한 경계에 한 번만 (오른쪽·아래 쪽에서, 판 밖 관과의 경계는 긋지 않는다) */
      private drawJoint(k: number, bit: number, body: number) {
        const { n } = this.board;
        const col = k % n;
        if (bit !== RIGHT && bit !== DOWN) return;
        if (bit === RIGHT && col === n - 1) return;
        const c = this.cell;
        const w = c * JOINT.width;
        const x = this.left + col * c + (bit === RIGHT ? c : c / 2);
        const y = BOARD.top + Math.floor(k / n) * c + (bit === DOWN ? c : c / 2);
        this.overlay.fillStyle(COLORS.ink, JOINT.alpha);
        if (bit === RIGHT) this.overlay.fillRect(x - w / 2, y - body / 2, w, body);
        else this.overlay.fillRect(x - body / 2, y - w / 2, body, w);
      }
    },
};
