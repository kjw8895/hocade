// 블록 굴리기 씬 (docs/GAMES.md "블록 굴리기", SPEC M5-68). 캔버스 안에는 무대·블록·낙하 수·화면 방향키만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 무대는 서버와 같은 시드로 rules.board가 만든다. 굴리기도 같은 rules.move로 바로 반영해 그린다
// (서버는 같은 수를 같은 규칙으로 반영하므로 낙하·도착이 어긋나지 않는다. 도착 시각만 서버가 받은 시각으로 정한다).
//
// 그리기는 시안(M5-66)과 같다: 칸 좌표(x 오른쪽, y 화면 안쪽, z 위)를 고정 카메라(앞에서 50도 내려다봄)로
// 투영해 상자 면을 다각형으로 칠한다. 볼록한 상자라 보이는 면끼리 겹치지 않아 면 정렬이 필요 없고,
// 타일끼리는 먼 줄부터 그린다. 이미지 리소스는 없다.
//
// 연출(구르기 0.15초, 낙하 0.6초, 도착 가라앉기)은 화면에만 있다. 낙하 연출 중 누른 방향은 버리고,
// 구르는 중 누른 방향은 하나까지 기억했다가 구르기가 끝나면 이어서 굴린다 (그때 서버에 보낸다).
import type { Dir as InputDir, GameScene, GameSceneContext } from "@hocade/shared";
import { PLAYER_COLORS, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import {
  type Block,
  type BlockRollBoard,
  type BlockRollPlay,
  type Dir,
  roll,
  rules,
} from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 연출 시간 (SPEC Q104 임시값) */
const ROLL_MS = 150;
const FALL_MS = 600;
const SINK_MS = 500;

/** 카메라: 앞에서 비스듬히 (시안 A안). 위 키 = 화면 안쪽 */
const ELEV = (50 * Math.PI) / 180;
const SE = Math.sin(ELEV);
const CE = Math.cos(ELEV);

/** 무대를 맞춰 넣을 영역 (디자인 px). 아래는 방향키 자리를 비운다 */
const STAGE = { top: 150, bottom: 930, side: 28 };

/**
 * 화면 방향키: 키보드 배열(위 한 칸 / 그 아래 왼쪽·아래·오른쪽)을 화면 아래 가운데에 둔다 (2026-12-02 사용자 결정,
 * 처음엔 조이스틱 자리인 왼쪽 아래). 아래 여백은 조이스틱(TouchControls)과 같은 24 CSS px = 디자인 48px,
 * 버튼 60 CSS px = 120px, 간격 12px
 */
const PAD = { margin: 48, size: 120, gap: 12, radius: 28, depth: 10 };
/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

/** 나무 보드 (시안 결정): 짙은 초록 펠트 + 나무 체커 타일 */
const STYLE = {
  bg: 0x2e4b3c,
  top: 0xecc98f,
  top2: 0xddb576,
  side: 0xa8783f,
  edge: 0x8a5f2e,
  tileH: 0.36,
  stroke: { color: 0x46280a, alpha: 0.3 },
  bevel: { color: 0xfff0d2, alpha: 0.35, inset: 0.72 },
  hole: 0x1d140a,
  holeRim: 0xb98d50,
  holeGlow: 0xfff0c8,
  start: 0x3d8bff,
  blockStroke: { color: 0x28140a, alpha: 0.5 },
  shadow: { color: 0x000000, alpha: 0.3 },
  pad: 0x3a5c4a,
  padDown: 0x4b735e,
  padShadow: 0x1b2e24,
  ink: 0xf3ead8,
  text: "#f3ead8",
};

/** 상자 면: 꼭짓점 번호(비트 x·y·z), 바깥에서 볼 때 반시계 */
const FACES = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
] as const;

type V3 = [number, number, number];
type P2 = { x: number; y: number };
/** Graphics.fillPoints·strokePoints는 x·y만 읽는다. 타입만 Vector2[]로 맞춘다 */
const v2 = (pts: P2[]) => pts as unknown as Phaser.Math.Vector2[];

/** [x, y, z, 폭, 깊이, 높이] 상자의 꼭짓점 8개 */
function corners(x: number, y: number, z: number, w: number, d: number, h: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i < 8; i++)
    out.push([x + (i & 1) * w, y + ((i >> 1) & 1) * d, z + ((i >> 2) & 1) * h]);
  return out;
}

function boxOf(b: Block): V3[] {
  if (b.o === "S") return corners(b.x, b.y, 0, 1, 1, 2);
  if (b.o === "X") return corners(b.x, b.y, 0, 2, 1, 1);
  return corners(b.x, b.y, 0, 1, 2, 1);
}

/** 구르는 중인 상자: 나가는 쪽 아래 모서리를 축으로 t(0~1) × 90도 */
function rolling(from: Block, dir: Dir, t: number): V3[] {
  const pts = boxOf(from);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const th = (Math.PI / 2) * Math.min(1, t);
  const c = Math.cos(th);
  const s = Math.sin(th);
  return pts.map(([px, py, pz]): V3 => {
    if (dir === "right") {
      const dx = px - x1;
      return [x1 + dx * c + pz * s, py, -dx * s + pz * c];
    }
    if (dir === "left") {
      const dx = px - x0;
      return [x0 + dx * c - pz * s, py, dx * s + pz * c];
    }
    if (dir === "up") {
      const dy = py - y1;
      return [px, y1 + dy * c + pz * s, -dy * s + pz * c];
    }
    const dy = py - y0;
    return [px, y0 + dy * c - pz * s, dy * s + pz * c];
  });
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** 면 법선이 카메라 쪽을 보는 정도 (양수면 보인다) */
const toward = (n: V3) => -n[1] * CE + n[2] * SE;

/** 0xRRGGBB 두 색을 t로 섞는다 */
function mix(a: number, b: number, t: number): number {
  const ch = (sh: number) => Math.round(((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}
const hex = (s: string) => Number.parseInt(s.replace("#", ""), 16);

/** 윗면 네 점을 가운데로 t만큼 줄인다 */
function inset(pts: P2[], t: number): P2[] {
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  return pts.map((p) => ({ x: cx + (p.x - cx) * t, y: cy + (p.y - cy) * t }));
}

const PAD_DIRS: readonly Dir[] = ["up", "left", "down", "right"];

interface PadButton {
  dir: Dir;
  x: number;
  y: number;
  g: Phaser.GameObjects.Graphics;
  down: boolean;
  flashUntil: number;
  drawn: string;
}

/** 화면에 보이는 블록 상태. 논리 상태(play)는 누른 즉시 바뀌고, 이것은 연출을 따라간다 */
type Anim =
  | { kind: "idle" }
  | { kind: "roll"; from: Block; dir: Dir; t: number; after: BlockRollPlay; fell: boolean }
  | { kind: "fall"; at: Block; t: number }
  | { kind: "sink"; t: number };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class BlockRollScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board: BlockRollBoard = rules.board(createRng(ctx.seed), this.cfg);
      private tiles = new Set(this.board.tiles);
      /** 화면이 아는 내 상태 (서버와 같은 rules.move로 바꾼다) */
      private play: BlockRollPlay = rules.start(this.board);
      /** 보이는 블록 자세 (구르기가 끝나야 play를 따라간다) */
      private shown: Block = { ...this.board.start, o: "S" };
      private anim: Anim = { kind: "idle" };
      /** 구르는 중에 누른 방향 하나 */
      private pending: Dir | null = null;
      /** 지금까지 보낸 수 (서버는 q가 이것과 같을 때만 받는다, SPEC Q46) */
      private q = 0;
      private unit = 1;
      /** 무대 그림의 위 끝 y (블록이 선 높이 포함). 도착 문구를 그 위에 둔다 */
      private stageTop = STAGE.top;
      private ox = 0;
      private oy = 0;
      private blockG!: Phaser.GameObjects.Graphics;
      private fxG!: Phaser.GameObjects.Graphics;
      private fallsText!: Phaser.GameObjects.Text;
      private doneText!: Phaser.GameObjects.Text;
      private doneSub!: Phaser.GameObjects.Text;
      private buttons: PadButton[] = [];
      private color = PLAYER_COLORS[ctx.players.find((p) => p.id === ctx.me)?.index ?? 0]!;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(STYLE.bg);
        this.fit();
        this.drawTiles(this.add.graphics().setDepth(2));
        this.fxG = this.add.graphics().setDepth(3);
        this.blockG = this.add.graphics().setDepth(5);
        this.fallsText = this.add
          .text(W / 2, 92, "", {
            fontFamily: "sans-serif",
            fontSize: "40px",
            fontStyle: "bold",
            color: STYLE.text,
          })
          .setOrigin(0.5)
          .setDepth(20);
        this.doneText = this.add
          .text(W / 2, 470, ctx.t("arrived"), {
            fontFamily: "sans-serif",
            fontSize: "96px",
            fontStyle: "bold",
            color: STYLE.text,
            stroke: "#1b2e24",
            strokeThickness: 10,
          })
          .setOrigin(0.5)
          .setDepth(20)
          .setVisible(false);
        this.doneSub = this.add
          .text(W / 2, 560, "", {
            fontFamily: "sans-serif",
            fontSize: "40px",
            fontStyle: "bold",
            color: STYLE.text,
            stroke: "#1b2e24",
            strokeThickness: 8,
            align: "center",
          })
          .setOrigin(0.5, 0)
          .setDepth(20)
          .setVisible(false);
        this.buildPad();
        this.updateFalls();
      }

      override update(_time: number, delta: number) {
        for (const dir of ctx.input.read().dirs ?? []) {
          this.flash(dir);
          this.press(dir);
        }
        this.step(Math.min(delta, 50));
        this.drawBlock();
        this.drawFx();
        this.drawPad();
      }

      // ── 진행 ─────────────────────────────────────────

      /** 방향 하나. 구르는 중이면 기억만, 떨어지는 중·도착 뒤면 버린다 */
      private press(dir: InputDir) {
        if (this.play.doneAt !== null || this.anim.kind === "fall" || this.anim.kind === "sink")
          return;
        if (this.anim.kind === "roll") {
          this.pending = dir;
          return;
        }
        this.startRoll(dir);
      }

      /** 서버에 보내고 같은 규칙으로 바로 반영한다. 보이는 블록은 구르기가 끝나면 따라간다 */
      private startRoll(dir: Dir) {
        const from: Block = { x: this.play.x, y: this.play.y, o: this.play.o };
        ctx.net.send({ q: this.q, a: dir });
        this.q += 1;
        // 도착 시각은 서버가 받은 시각으로 정한다. 화면 글에만 쓰는 값이다
        const atMs = Math.max(
          0,
          Math.round(performance.now() - (ctx.startedAt ?? performance.now())),
        );
        const after = rules.move(this.board, this.play, dir, atMs);
        const fell = after.falls > this.play.falls;
        this.play = after;
        this.anim = { kind: "roll", from, dir, t: 0, after, fell };
        // 화면에는 쓰지 않는다. 방 E2E가 수가 보내졌는지 상태로 확인하는 용도 (sceneEvent("moved"))
        ctx.events.emit("moved", { q: this.q, play: after });
      }

      private step(delta: number) {
        const a = this.anim;
        if (a.kind === "roll") {
          a.t += delta / ROLL_MS;
          if (a.t < 1) return;
          const landed = roll(a.from, a.dir);
          if (a.fell) {
            // 떨어짐: 구른 자리에서 아래로 빠진다. 끝나면 시작 칸에 세운다
            this.anim = { kind: "fall", at: landed, t: 0 };
            this.pending = null;
            ctx.sound?.play("wrong");
          } else if (a.after.doneAt !== null) {
            this.shown = landed;
            this.anim = { kind: "sink", t: 0 };
            this.pending = null;
            this.showDone(a.after);
            ctx.sound?.play("correct");
          } else {
            this.shown = landed;
            this.anim = { kind: "idle" };
            const next = this.pending;
            this.pending = null;
            if (next) this.startRoll(next);
          }
          this.updateFalls();
          return;
        }
        if (a.kind === "fall") {
          a.t += delta / FALL_MS;
          if (a.t >= 1) {
            this.shown = { ...this.board.start, o: "S" };
            this.anim = { kind: "idle" };
          }
          return;
        }
        if (a.kind === "sink") a.t = Math.min(1, a.t + delta / SINK_MS);
      }

      private updateFalls() {
        this.fallsText.setText(ctx.t("falls", { n: this.play.falls }));
      }

      private showDone(play: BlockRollPlay) {
        const time = (Math.floor((play.doneAt ?? 0) / 10) / 100).toFixed(2);
        // 무대를 가리지 않게 무대 위 여백에 (큰 글 → 작은 글 두 줄이 무대 위 끝에 닿지 않게)
        const subY = Math.max(STAGE.top + 120, this.stageTop - 110);
        this.doneText.setY(subY - 60).setVisible(true);
        this.doneSub.setY(subY);
        const lines = [ctx.t("arrivedSub", { time, n: play.falls })];
        if (ctx.players.length > 1) lines.push(ctx.t("waiting"));
        this.doneSub.setText(lines.join("\n")).setVisible(true);
        this.tweens.add({
          targets: this.doneText,
          scale: { from: 0.6, to: 1 },
          duration: 220,
          ease: "Back.Out",
        });
      }

      // ── 그리기 ───────────────────────────────────────

      private proj(p: V3): P2 {
        const up = p[1] * SE + p[2] * CE;
        return { x: this.ox + p[0] * this.unit, y: this.oy - up * this.unit };
      }

      /** 무대 전체(블록이 설 높이까지)가 STAGE 영역에 들어가게 배율·원점을 정한다. 카메라는 고정 */
      private fit() {
        const xs: number[] = [];
        const ys: number[] = [];
        for (const n of this.board.tiles) {
          const x = n % this.board.w;
          const y = Math.floor(n / this.board.w);
          for (const p of corners(x, y, -STYLE.tileH, 1, 1, 2 + STYLE.tileH)) {
            xs.push(p[0]);
            ys.push(-(p[1] * SE + p[2] * CE));
          }
        }
        const minX = Math.min(...xs);
        const maxX = Math.max(...xs);
        const minY = Math.min(...ys);
        const maxY = Math.max(...ys);
        const k = Math.min(
          (W - STAGE.side * 2) / (maxX - minX),
          (STAGE.bottom - STAGE.top) / (maxY - minY),
        );
        this.unit = k;
        this.ox = W / 2 - ((minX + maxX) / 2) * k;
        this.oy = (STAGE.top + STAGE.bottom) / 2 - ((minY + maxY) / 2) * k;
        this.stageTop = this.oy + minY * k;
      }

      private poly(g: Phaser.GameObjects.Graphics, pts: P2[], fill: number, alpha = 1) {
        g.fillStyle(fill, alpha);
        g.fillPoints(v2(pts), true);
      }

      /** 볼록한 상자 하나. color(n)이 면 색, onTop(윗면 점들)으로 윗면에 덧그린다 */
      private box(
        g: Phaser.GameObjects.Graphics,
        pts: V3[],
        color: (n: V3) => number,
        stroke: { color: number; alpha: number; width: number },
        onTop?: (top: P2[]) => void,
      ) {
        const P = pts.map((p) => this.proj(p));
        for (const f of FACES) {
          const n = cross(sub(pts[f[1]]!, pts[f[0]]!), sub(pts[f[2]]!, pts[f[0]]!));
          if (toward(n) <= 1e-6) continue;
          const fp = f.map((i) => P[i]!);
          this.poly(g, fp, color(n));
          g.lineStyle(stroke.width, stroke.color, stroke.alpha);
          g.strokePoints(v2(fp), true, true);
          const len = Math.hypot(n[0], n[1], n[2]) || 1;
          if (onTop && n[2] / len > 0.7) onTop(fp);
        }
      }

      /** 타일은 움직이지 않으므로 처음에 한 번 그린다. 먼 줄(y가 큰 줄)부터 */
      private drawTiles(g: Phaser.GameObjects.Graphics) {
        const { w } = this.board;
        const order = [...this.board.tiles].sort(
          (a, b) => Math.floor(b / w) - Math.floor(a / w) || a - b,
        );
        for (const n of order) {
          const x = n % w;
          const y = Math.floor(n / w);
          const isHole = x === this.board.goal.x && y === this.board.goal.y;
          const top = (x + y) % 2 ? STYLE.top2 : STYLE.top;
          this.box(
            g,
            corners(x, y, -STYLE.tileH, 1, 1, STYLE.tileH),
            (nv) => {
              const len = Math.hypot(nv[0], nv[1], nv[2]) || 1;
              if (nv[2] / len > 0.7) return isHole ? STYLE.holeRim : top;
              return Math.abs(nv[0]) > Math.abs(nv[1]) ? STYLE.edge : STYLE.side;
            },
            { ...STYLE.stroke, width: 2 },
            (fp) => {
              if (isHole) this.poly(g, inset(fp, 0.68), STYLE.hole);
              else this.poly(g, inset(fp, STYLE.bevel.inset), STYLE.bevel.color, STYLE.bevel.alpha);
            },
          );
        }
        // 시작 칸: 파란 점선 사각형
        const s = this.board.start;
        const q = [
          [s.x + 0.22, s.y + 0.22],
          [s.x + 0.78, s.y + 0.22],
          [s.x + 0.78, s.y + 0.78],
          [s.x + 0.22, s.y + 0.78],
        ].map(([x, y]) => this.proj([x!, y!, 0.002]));
        g.lineStyle(4, STYLE.start, 1);
        for (let i = 0; i < 4; i++) {
          const a = q[i]!;
          const b = q[(i + 1) % 4]!;
          for (let k = 0; k < 4; k++) {
            const t0 = k / 4;
            const t1 = t0 + 0.14;
            g.lineBetween(
              a.x + (b.x - a.x) * t0,
              a.y + (b.y - a.y) * t0,
              a.x + (b.x - a.x) * t1,
              a.y + (b.y - a.y) * t1,
            );
          }
        }
      }

      /** 구멍의 깜빡이는 테두리와 블록 그림자 (타일 위, 블록 아래) */
      private drawFx() {
        const g = this.fxG;
        g.clear();
        const { x, y } = this.board.goal;
        const top = [
          [x, y],
          [x + 1, y],
          [x + 1, y + 1],
          [x, y + 1],
        ].map(([a, b]) => this.proj([a!, b!, 0]));
        const pulse = 0.5 + 0.5 * Math.sin(this.time.now / 260);
        g.lineStyle(5, STYLE.holeGlow, 0.35 + 0.65 * pulse);
        g.strokePoints(v2(inset(top, 0.68 + 0.12 * pulse)), true, true);
        const a = this.anim;
        if (a.kind === "fall" || a.kind === "sink") return;
        const base = a.kind === "roll" ? a.from : this.shown;
        const pts = boxOf(base);
        const xs = pts.map((p) => p[0]);
        const ys = pts.map((p) => p[1]);
        const [x0, x1, y0, y1] = [
          Math.min(...xs),
          Math.max(...xs),
          Math.min(...ys),
          Math.max(...ys),
        ];
        const sh = [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y1],
        ].map(([px, py]) => this.proj([px!, py!, 0.003]));
        this.poly(g, sh, STYLE.shadow.color, STYLE.shadow.alpha);
      }

      private drawBlock() {
        const g = this.blockG;
        g.clear();
        const a = this.anim;
        let pts: V3[];
        let alpha = 1;
        if (a.kind === "roll") pts = rolling(a.from, a.dir, a.t);
        else if (a.kind === "fall") {
          pts = boxOf(a.at).map(([x, y, z]): V3 => [x, y, z - 9 * a.t * a.t]);
          alpha = 1 - a.t;
        } else if (a.kind === "sink") {
          // 구멍 속으로 들어간 부분은 안 보이므로 타일 높이(0) 위로 남은 부분만 그린다.
          // 타일 뒤(depth 1)에 그리면 먼 줄 너머로 블록 윗부분이 삐져나와 보인다
          const sunk = 2.3 * a.t;
          if (sunk >= 2) {
            g.setVisible(false);
            return;
          }
          pts = boxOf(this.shown).map(([x, y, z]): V3 => [x, y, Math.max(0, z - sunk)]);
        } else pts = boxOf(this.shown);
        g.setVisible(true);
        // 무대 밖으로 떨어지면 1/4 이후 타일 뒤에 그린다
        const below = a.kind === "fall" && a.t > 0.25;
        g.setDepth(below ? 1 : 5).setAlpha(alpha);
        const fill = hex(this.color.fill);
        const shade = hex(this.color.shade);
        this.box(
          g,
          pts,
          (n) => {
            const len = Math.hypot(n[0], n[1], n[2]) || 1;
            if (n[2] / len > 0.7) return mix(fill, 0xffffff, 0.22);
            const lit = Math.max(0, (-n[0] / len) * 0.6 - (n[1] / len) * 0.8);
            return mix(shade, fill, 0.25 + lit * 0.75);
          },
          { ...STYLE.blockStroke, width: 2.4 },
        );
      }

      // ── 화면 방향키 ─────────────────────────────────

      private buildPad() {
        const { margin, size, gap } = PAD;
        // 세 칸 묶음(좌·아래·우)을 가로 가운데에
        const left = (W - (size * 3 + gap * 2)) / 2;
        for (const dir of PAD_DIRS) {
          const col = dir === "left" ? 0 : dir === "right" ? 2 : 1;
          const row = dir === "up" ? 0 : 1;
          const x = left + col * (size + gap);
          const y = H - margin - size - (1 - row) * (size + gap);
          const g = this.add.graphics().setDepth(PAD.depth);
          const button: PadButton = { dir, x, y, g, down: false, flashUntil: 0, drawn: "" };
          this.buttons.push(button);
          const zone = this.add
            .zone(x, y, size, size)
            .setOrigin(0, 0)
            .setDepth(PAD.depth + 1)
            .setInteractive({ useHandCursor: true });
          zone.on("pointerdown", () => {
            button.down = true;
            this.press(dir);
          });
          zone.on("pointerup", () => (button.down = false));
          zone.on("pointerout", () => (button.down = false));
        }
        this.drawPad();
      }

      private flash(dir: InputDir) {
        const button = this.buttons.find((b) => b.dir === dir);
        if (button) button.flashUntil = this.time.now + FLASH_MS;
      }

      /** 바뀐 버튼만 다시 그린다. 눌리면 그림자만큼 내려간다 */
      private drawPad() {
        const { size, radius } = PAD;
        for (const b of this.buttons) {
          const pressed = b.down || this.time.now < b.flashUntil;
          const state = pressed ? "down" : "up";
          if (b.drawn === state) continue;
          b.drawn = state;
          const g = b.g;
          g.clear();
          const dy = pressed ? 8 : 0;
          if (!pressed) {
            g.fillStyle(STYLE.padShadow, 1);
            g.fillRoundedRect(b.x, b.y + 8, size, size, radius);
          }
          g.fillStyle(pressed ? STYLE.padDown : STYLE.pad, 1);
          g.fillRoundedRect(b.x, b.y + dy, size, size, radius);
          // 화살표 삼각형 (시점 A는 위 키 = 화면 위)
          const cx = b.x + size / 2;
          const cy = b.y + dy + size / 2;
          const r = size * 0.22;
          const ang = { up: -90, down: 90, left: 180, right: 0 }[b.dir] * (Math.PI / 180);
          const pt = (a: number, rr: number) => ({
            x: cx + Math.cos(ang + a) * rr,
            y: cy + Math.sin(ang + a) * rr,
          });
          g.fillStyle(STYLE.ink, 1);
          g.fillTriangle(
            pt(0, r).x,
            pt(0, r).y,
            pt(2.4, r).x,
            pt(2.4, r).y,
            pt(-2.4, r).x,
            pt(-2.4, r).y,
          );
        }
      }
    },
};
