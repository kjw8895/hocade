// 원 그리기 씬 (SPEC M5-100, docs/GAMES.md "원 그리기 › 화면·공개"). 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 그리기: 판 위를 누른 채 끌어 그리고, 손을 떼면 선을 64점으로 다시 찍어(rules.resample) { q: 0, a: { path } }를 한 번 보낸다.
// 같은 rules.grade로 바로 점수를 띄운다 (서버 채점과 같은 함수). 선이 X의 판정 부분을 건드리면 X가 빨갛게 바뀐다.
// 남의 선은 공유 판(ctx.net.onSnapshot)으로 받아 두기만 하고 라운드 중에는 그리지 않는다.
// 공개(라운드 결과 앞 6초, ctx.reveal): 캐릭터가 판을 들고 낮은 점수부터 한 명씩 뒤집는다. 순서는 reveal.ts.
// 시작 전 X 바깥에 크기 안내 점선 원을 두고 처음 누르면 지운다 (SPEC Q135).
// 진행은 ctx.events로 알린다: "guide"(안내 점선 원 보임), "x"(X 건드림), "drawn"(낸 선과 점수), "reveal"(공개 진행). E2E가 캔버스 글자 대신 본다
import type { GameScene, GameSceneContext, PlayerId, RankEntry } from "@hocade/shared";
import { PLAYER_COLORS, SCENE_UI, STICKER } from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_H, FIGURE_ORIGIN, FIGURE_W, frameName, HAND_Y } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import {
  flipIntervalMs,
  percent,
  REVEAL_LEAD_MS,
  revealOrder,
  seatRows,
  winnersOf,
  type RevealCard,
} from "./reveal";
import {
  BOARD_SIZE,
  CENTER,
  grade,
  MIN_STROKE,
  resample,
  rules,
  strokeLength,
  toPoints,
  touchesX,
  X_TIP,
  type CircleDrawPlay,
  type CircleDrawShared,
  type Grade,
  type Point,
} from "./rules";

const ATLAS = "circle-draw";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 디자인 해상도 720×960 (manifest.stageAspect "3:4", ADR-49) */
const W = 720;
/** 판: 흰 정사각형. 판 좌표 0~1000을 이 크기에 그린다 */
const BOARD = { size: 640, top: 180, radius: 24 };
const BOARD_LEFT = (W - BOARD.size) / 2;
const SCALE = BOARD.size / BOARD_SIZE;
/** 위 글 (안내 두 줄 / 다 그린 뒤 점수와 이유), 아래 글 */
const TOP = { line1: 70, line2: 124, score: 80, sub: 144 };
const BOTTOM_Y = 885;
/** 선 굵기, 시작 점, X 굵기 (px) */
const STROKE = 12;
const START = { r: 13, rim: 5 };
const X_WIDTH = 14;
/** 시작 전 크기 안내 점선 원 (판 좌표 반지름). X 끝(200)과 X 굵기 바로 바깥. 처음 누르는 순간 사라져 따라 그릴 수 없다 */
const GUIDE_R = 240;
const GUIDE_FADE_MS = 150;
/** 끄는 중 이 거리(판 좌표)보다 가까운 점은 버린다 */
const MIN_STEP = 3;
/** 카드 뒤집기 반쪽 시간, 왕관 떨어지는 시간 */
const FLIP_HALF_MS = 110;
const CROWN_MS = 600;

/** "#rrggbb" → 0xrrggbb */
const hex = (c: string) => Number.parseInt(c.slice(1), 16);

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  board: 0xffffff,
  boardEdge: 0xd8d1bd,
  x: 0xc9c2b3,
  xHit: 0xd94a4f,
  fit: 0x3ccf6e,
  ink: 0x1f2433,
  cardBack: SCENE_UI.button.panel,
  cardNone: 0xc9c3b4,
  gold: SCENE_UI.accent,
  crown: 0xffc93c,
  crownEdge: 0xc7921b,
};
const TEXT = {
  ink: "#1f2433",
  soft: "#5b6275",
  miss: "#d94a4f",
  on: SCENE_UI.text.on,
  gold: "#a37a00",
  rim: STICKER.rim,
};
const FONT = "sans-serif";

/** 판 좌표 → 화면 좌표 */
const toScreen = (p: Point) => ({
  x: BOARD_LEFT + p[0] * SCALE,
  y: BOARD.top + p[1] * SCALE,
});

interface RevealState {
  /** 순위를 받은 시각 (performance.now). 프레임이 느려도 실제 시계로 진행한다 */
  at: number;
  interval: number;
  title: Phaser.GameObjects.Text;
  sub: Phaser.GameObjects.Text;
  done: boolean;
}

interface Seat {
  card: RevealCard;
  colorIndex: number;
  nickname: string;
  path: number[] | null;
  box: Phaser.GameObjects.Container;
  face: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  cardW: number;
  cardH: number;
  open: boolean;
  winner: boolean;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class CircleDrawScene extends Phaser.Scene {
      private board = rules.board();
      /** 서버와 같은 rules.move로 바꾸는 내 상태 (선을 내면 path가 생긴다) */
      private play: CircleDrawPlay = rules.start();
      private color = PLAYER_COLORS[ctx.players.find((p) => p.id === ctx.me)?.index ?? 0]!;
      /** 플레이 시작 (performance.now 기준). 마감 뒤에는 그리기를 끝낸다 */
      private start = ctx.startedAt ?? performance.now();
      // 오늘의 도전은 manifest와 다른 제한시간을 넘긴다 (GameSceneContext.durationSec)
      private durationMs = (ctx.durationSec ?? manifest.durationSec) * 1000;
      /** 그리는 중인 선 (판 좌표). 그리지 않을 때 null */
      private stroke: Point[] | null = null;
      private xHit = false;
      /** 공유 판 (공개에서 남의 선을 그린다) */
      private shared: CircleDrawShared = rules.shared();
      private phase: "draw" | "reveal" = "draw";
      private playLayer!: Phaser.GameObjects.Container;
      private strokeG!: Phaser.GameObjects.Graphics;
      private xG!: Phaser.GameObjects.Graphics;
      private guideG!: Phaser.GameObjects.Graphics;
      private line1!: Phaser.GameObjects.Text;
      private line2!: Phaser.GameObjects.Text;
      private bottom!: Phaser.GameObjects.Text;
      private seats: Seat[] = [];
      private order: RevealCard[] = [];
      private flipped = 0;
      private reveal: RevealState | null = null;
      private unsubscribe: (() => void)[] = [];

      constructor() {
        super(manifest.id);
      }

      preload() {
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.playLayer = this.add.container(0, 0);
        const boardG = this.add
          .graphics()
          .fillStyle(COLORS.board, 1)
          .fillRoundedRect(BOARD_LEFT, BOARD.top, BOARD.size, BOARD.size, BOARD.radius)
          .lineStyle(3, COLORS.boardEdge, 1)
          .strokeRoundedRect(BOARD_LEFT, BOARD.top, BOARD.size, BOARD.size, BOARD.radius);
        this.guideG = this.add.graphics();
        this.dashedCircle(this.guideG, CENTER, CENTER, GUIDE_R, COLORS.x, 6);
        ctx.events.emit("guide", { shown: true });
        this.xG = this.add.graphics();
        this.strokeG = this.add.graphics();
        this.line1 = this.text(W / 2, TOP.line1, ctx.t("guide1"), 44, TEXT.ink);
        this.line2 = this.text(W / 2, TOP.line2, ctx.t("guide2"), 44, TEXT.ink);
        this.bottom = this.text(W / 2, BOTTOM_Y, "", 30, TEXT.soft).setVisible(false);
        this.playLayer.add([
          boardG,
          this.guideG,
          this.xG,
          this.strokeG,
          this.line1,
          this.line2,
          this.bottom,
        ]);
        this.drawX();

        this.add
          .zone(BOARD_LEFT, BOARD.top, BOARD.size, BOARD.size)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", (p: Phaser.Input.Pointer) => this.down(p.x, p.y));
        this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
          if (this.stroke && p.isDown) this.move(p.x, p.y);
        });
        this.input.on("pointerup", () => this.up());
        this.input.on("pointerupoutside", () => this.up());

        this.unsubscribe.push(
          ctx.net.onSnapshot((snap) => {
            if (snap && typeof snap === "object" && "paths" in snap) {
              this.shared = snap as CircleDrawShared;
            }
          }),
        );
        const off = ctx.reveal?.onRanking((ranking) => this.startReveal(ranking));
        if (off) this.unsubscribe.push(off);
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
          for (const u of this.unsubscribe) u();
        });
      }

      override update() {
        ctx.input.read();
        if (this.phase === "reveal") return this.tickReveal();
        // 마감에 그리는 중이면 그때까지 그린 선을 낸다
        if (this.stroke && !this.open()) this.up();
      }

      // ── 그리기 ───────────────────────────────────────

      /** 더 그릴 수 있나: 아직 안 냈고 마감 전 */
      private open(): boolean {
        if (this.play.path !== null || this.phase !== "draw") return false;
        return performance.now() - this.start < this.durationMs;
      }

      /** 화면 좌표 → 판 좌표 (판 밖이면 가장자리에 붙인다) */
      private toBoard(x: number, y: number): Point {
        const clamp = (v: number) => Math.min(BOARD_SIZE, Math.max(0, v));
        return [clamp((x - BOARD_LEFT) / SCALE), clamp((y - BOARD.top) / SCALE)];
      }

      private down(x: number, y: number) {
        if (!this.open()) return;
        // 처음 누르면 안내 점선 원을 지운다 (짧은 선으로 취소돼도 다시 띄우지 않는다)
        if (this.guideG.visible && this.guideG.alpha === 1) {
          this.tweens.add({
            targets: this.guideG,
            alpha: 0,
            duration: GUIDE_FADE_MS,
            onComplete: () => this.guideG.setVisible(false),
          });
          ctx.events.emit("guide", { shown: false });
        }
        this.stroke = [this.toBoard(x, y)];
        this.setXHit(false);
        this.redrawStroke();
      }

      private move(x: number, y: number) {
        if (!this.stroke) return;
        if (!this.open()) return this.up();
        const p = this.toBoard(x, y);
        const last = this.stroke[this.stroke.length - 1]!;
        if (Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_STEP) return;
        this.stroke.push(p);
        if (!this.xHit && touchesX(last, p)) this.setXHit(true);
        // 마지막 마디만 더 그린다 (매 이벤트마다 선 전체를 다시 그리지 않게)
        const a = toScreen(last);
        const b = toScreen(p);
        this.strokeG
          .lineStyle(STROKE, hex(this.color.fill), 1)
          .lineBetween(a.x, a.y, b.x, b.y)
          .fillStyle(hex(this.color.fill), 1)
          .fillCircle(b.x, b.y, STROKE / 2);
        this.drawStart();
      }

      /** 손을 뗌: 아주 짧은 선은 그리지 않은 것으로 보고 지운다. 아니면 64점으로 다시 찍어 낸다 */
      private up() {
        const stroke = this.stroke;
        if (!stroke) return;
        this.stroke = null;
        if (strokeLength(stroke) < MIN_STROKE) {
          this.strokeG.clear();
          this.setXHit(false);
          return;
        }
        const path = resample(stroke);
        ctx.net.send({ q: 0, a: { path } });
        this.play = rules.move(this.board, this.play, { path });
        const g = grade(path);
        ctx.events.emit("drawn", { path, value: g.value, miss: g.miss });
        this.showGrade(stroke, g);
        ctx.sound?.play(g.miss ? "wrong" : "correct");
      }

      private setXHit(hit: boolean) {
        if (this.xHit === hit) return;
        this.xHit = hit;
        this.drawX();
        ctx.events.emit("x", { touched: hit });
      }

      /** 가운데 X (끝은 X_TIP). 판정 부분을 건드리면 빨강 */
      private drawX() {
        const d = X_TIP / Math.SQRT2;
        const g = this.xG.clear().lineStyle(X_WIDTH, this.xHit ? COLORS.xHit : COLORS.x, 1);
        for (const [sx, sy] of [
          [1, 1],
          [1, -1],
        ] as const) {
          const a = toScreen([CENTER - d * sx, CENTER - d * sy]);
          const b = toScreen([CENTER + d * sx, CENTER + d * sy]);
          g.lineBetween(a.x, a.y, b.x, b.y);
          g.fillStyle(this.xHit ? COLORS.xHit : COLORS.x, 1)
            .fillCircle(a.x, a.y, X_WIDTH / 2)
            .fillCircle(b.x, b.y, X_WIDTH / 2);
        }
      }

      /** 선 전체와 시작 점 */
      private redrawStroke(points: readonly Point[] = this.stroke ?? []) {
        const g = this.strokeG.clear();
        if (points.length === 0) return;
        const fill = hex(this.color.fill);
        g.lineStyle(STROKE, fill, 1).fillStyle(fill, 1);
        for (let i = 0; i < points.length; i++) {
          const p = toScreen(points[i]!);
          g.fillCircle(p.x, p.y, STROKE / 2);
          if (i > 0) {
            const q = toScreen(points[i - 1]!);
            g.lineBetween(q.x, q.y, p.x, p.y);
          }
        }
        this.drawStart(points[0]!);
      }

      /** 시작 점: 플레이어 색 원에 흰 테두리 (어디로 돌아와 닫아야 하는지) */
      private drawStart(first: Point | undefined = this.stroke?.[0]) {
        if (!first) return;
        const s = toScreen(first);
        this.strokeG
          .fillStyle(0xffffff, 1)
          .fillCircle(s.x, s.y, START.r + START.rim)
          .fillStyle(hex(this.color.fill), 1)
          .fillCircle(s.x, s.y, START.r);
      }

      /** 다 그린 뒤: 위에 점수(와 0%면 이유), 가장 잘 맞는 원을 초록 점선으로 */
      private showGrade(stroke: readonly Point[], g: Grade) {
        this.redrawStroke(stroke);
        if (g.miss === null) this.dashedCircle(this.strokeG, g.cx, g.cy, g.r, COLORS.fit, 4);
        this.line1
          .setText(`${percent(g.value)}%`)
          .setY(TOP.score)
          .setFontSize(76)
          .setColor(g.miss ? TEXT.miss : TEXT.ink);
        this.line2
          .setText(
            g.miss === "enclose"
              ? ctx.t("missEnclose")
              : g.miss === "turn"
                ? ctx.t("missTurn")
                : "",
          )
          .setY(TOP.sub)
          .setFontSize(34)
          .setColor(TEXT.miss);
        this.bottom.setText(ctx.t("waiting")).setVisible(ctx.players.length > 1);
        this.tweens.add({
          targets: this.line1,
          scale: { from: 0.6, to: 1 },
          duration: 220,
          ease: "Back.Out",
        });
      }

      /** 점선 원 (중심·반지름은 판 좌표) */
      private dashedCircle(
        gr: Phaser.GameObjects.Graphics,
        cx: number,
        cy: number,
        radius: number,
        color: number,
        width: number,
      ) {
        const c = toScreen([cx, cy]);
        const r = radius * SCALE;
        const dashes = Math.max(12, Math.round((2 * Math.PI * r) / 22));
        gr.lineStyle(width, color, 1);
        for (let i = 0; i < dashes; i++) {
          const a0 = (i / dashes) * 2 * Math.PI;
          const a1 = a0 + (Math.PI / dashes) * 1.1;
          gr.beginPath();
          gr.arc(c.x, c.y, r, a0, a1);
          gr.strokePath();
        }
      }

      private text(x: number, y: number, s: string, px: number, color: string) {
        return this.add
          .text(x, y, s, {
            fontFamily: FONT,
            fontSize: `${px}px`,
            fontStyle: "bold",
            color,
            stroke: TEXT.rim,
            strokeThickness: 8,
            align: "center",
          })
          .setOrigin(0.5);
      }

      // ── 공개 ─────────────────────────────────────────

      private startReveal(ranking: readonly RankEntry[]) {
        if (this.phase === "reveal") return;
        this.phase = "reveal";
        this.stroke = null;
        this.playLayer.setVisible(false);
        this.order = revealOrder(ranking, ctx.seed);
        const winners = winnersOf(ranking);
        const title = this.text(W / 2, 70, ctx.t("revealTitle"), 48, TEXT.ink);
        const sub = this.text(W / 2, 128, "", 32, TEXT.soft);
        this.buildSeats(this.order, winners);
        this.reveal = {
          at: performance.now(),
          interval: flipIntervalMs(this.order.length),
          title,
          sub,
          done: false,
        };
        this.report();
      }

      private tickReveal() {
        const r = this.reveal;
        if (!r || r.done) return;
        const elapsed = performance.now() - r.at;
        while (
          this.flipped < this.order.length &&
          elapsed >= REVEAL_LEAD_MS + this.flipped * r.interval
        ) {
          this.flipStep(this.flipped);
        }
        if (elapsed < REVEAL_LEAD_MS + this.order.length * r.interval) return;
        r.done = true;
        this.finish(r);
      }

      /** 이 사람의 선: 공유 판, 내 선은 아직 공유 판에 없어도 내 play로 */
      private pathOf(id: PlayerId): number[] | null {
        return this.shared.paths[id] ?? (id === ctx.me ? this.play.path : null);
      }

      private buildSeats(cards: readonly RevealCard[], winners: readonly PlayerId[]) {
        // 자리는 참가자 색 번호 순서 (공개 순서와 다르다). 방을 나간 사람은 ctx.players에 없을 수 있다
        const slots = cards.map((card, i) => {
          const p = ctx.players.find((s) => s.id === card.playerId);
          return { card, colorIndex: p?.index ?? i, nickname: p?.nickname ?? "?" };
        });
        slots.sort((a, b) => a.colorIndex - b.colorIndex);
        const rows = seatRows(slots.length);
        const perRow = Math.max(...rows);
        // 한 줄이면 판을 크게, 두 줄이면 위 줄 왕관이 제목에, 아래 줄 왕관이 위 줄 이름에 닿지 않게 작게
        const one = rows.length === 1;
        const slotW = Math.min(one ? 200 : 170, (W - 40) / perRow);
        const scale = Math.min(one ? 1.5 : 1, slotW / (FIGURE_W + 26));
        const cardW = Math.round(Math.min(one ? 180 : 128, slotW - 12));
        const cardH = Math.round(cardW * 1.22);
        // 발 높이: 한 줄이면 아래쪽, 두 줄이면 위·아래
        const feet = one ? [800] : [530, 905];
        let i = 0;
        rows.forEach((count, r) => {
          const rowW = count * slotW;
          for (let c = 0; c < count; c++, i++) {
            const slot = slots[i]!;
            const x = (W - rowW) / 2 + slotW * (c + 0.5);
            const footY = feet[r]!;
            this.add
              .image(x, footY, ATLAS, frameName(slot.colorIndex % PLAYER_COLORS.length))
              .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
              .setScale(scale);
            this.text(x, footY + 34, slot.nickname, 26, TEXT.ink)
              .setWordWrapWidth(slotW - 6)
              .setMaxLines(1);
            // 판 아래 가장자리가 손 바로 위에 오게 (손이 판 밑에 살짝 보인다)
            const handY = footY - (FIGURE_ORIGIN.y * FIGURE_H - HAND_Y) * scale;
            const box = this.add.container(x, handY - 4 * scale - cardH / 2);
            const face = this.add.graphics();
            const label = this.text(0, 0, "?", Math.round(cardW * 0.5), TEXT.on);
            box.add([face, label]);
            const seat: Seat = {
              ...slot,
              path: slot.card.value === null ? null : this.pathOf(slot.card.playerId),
              box,
              face,
              label,
              cardW,
              cardH,
              open: false,
              winner: winners.includes(slot.card.playerId),
            };
            this.drawCard(seat);
            this.seats.push(seat);
          }
        });
      }

      /** 판: 뒷면 "?", 앞면은 흰 판에 그 사람 원과 아래 점수, 안 그린 사람은 회색 "안 그림" */
      private drawCard(seat: Seat) {
        const { cardW: w, cardH: h, face, label } = seat;
        face.clear();
        if (!seat.open) {
          face.fillStyle(COLORS.cardBack, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 14);
          label
            .setText("?")
            .setColor(TEXT.on)
            .setFontSize(Math.round(w * 0.5))
            .setY(0);
          return;
        }
        if (seat.card.value === null) {
          face.fillStyle(COLORS.cardNone, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 14);
          label
            .setText(ctx.t("notDrawn"))
            .setColor(TEXT.soft)
            .setFontSize(Math.round(w * 0.2))
            .setY(0);
          return;
        }
        const gold = seat.winner && this.reveal?.done;
        face
          .fillStyle(0xffffff, 1)
          .fillRoundedRect(-w / 2, -h / 2, w, h, 14)
          .lineStyle(gold ? 7 : 4, gold ? COLORS.gold : COLORS.ink, 1)
          .strokeRoundedRect(-w / 2, -h / 2, w, h, 14);
        // 원 그림: 위쪽 정사각형(가로 w)에 판 전체를 줄여 그린다
        const area = w * 0.9;
        const top = -h / 2 + (w - area) / 2;
        const k = area / BOARD_SIZE;
        const pts = seat.path ? toPoints(seat.path) : [];
        const fill = hex(PLAYER_COLORS[seat.colorIndex % PLAYER_COLORS.length]!.fill);
        face.lineStyle(Math.max(3, w * 0.035), fill, 1);
        for (let i = 1; i < pts.length; i++) {
          face.lineBetween(
            -area / 2 + pts[i - 1]![0] * k,
            top + pts[i - 1]![1] * k,
            -area / 2 + pts[i]![0] * k,
            top + pts[i]![1] * k,
          );
        }
        label
          .setText(`${percent(seat.card.value)}%`)
          .setColor(gold ? TEXT.gold : TEXT.ink)
          .setFontSize(Math.round(w * 0.2))
          .setY(h / 2 - (h - w) / 2 - 2);
      }

      /** k번째 판을 뒤집는다. 상태는 바로 정하고, 앞면은 접힌 순간(애니메이션 가운데)에 그린다 */
      private flipStep(k: number) {
        this.flipped = k + 1;
        const seat = this.seats.find((s) => s.card === this.order[k]);
        if (!seat) return;
        seat.open = true;
        this.tweens.add({
          targets: seat.box,
          scaleX: 0,
          duration: FLIP_HALF_MS,
          ease: "Sine.easeIn",
          onComplete: () => {
            this.drawCard(seat);
            this.tweens.add({
              targets: seat.box,
              scaleX: 1,
              duration: FLIP_HALF_MS,
              ease: "Sine.easeOut",
            });
          },
        });
        this.report();
      }

      private finish(r: RevealState) {
        const winners = this.seats.filter((s) => s.winner);
        if (winners.length === 0) {
          r.title.setText(ctx.t("noWinner"));
          this.report([]);
          return;
        }
        r.title.setText(
          winners.length === 1
            ? ctx.t("winner", { name: winners[0]!.nickname })
            : ctx.t("winnerTie"),
        );
        r.sub.setText(ctx.t("winnerSub", { score: percent(winners[0]!.card.value ?? 0) }));
        for (const seat of winners) {
          this.drawCard(seat);
          const crown = this.crown(seat.cardW * 0.6);
          crown.setPosition(seat.box.x, -80);
          this.tweens.add({
            targets: crown,
            y: seat.box.y - seat.cardH / 2 - crown.height * 0.35,
            duration: CROWN_MS,
            ease: "Bounce.easeOut",
          });
        }
        this.report(winners.map((s) => s.card.playerId));
      }

      /** 왕관 (금색 세 봉우리) */
      private crown(w: number) {
        const h = w * 0.7;
        const pts = [
          { x: -w / 2, y: h / 2 },
          { x: -w / 2, y: -h / 4 },
          { x: -w / 4, y: h / 8 },
          { x: 0, y: -h / 2 },
          { x: w / 4, y: h / 8 },
          { x: w / 2, y: -h / 4 },
          { x: w / 2, y: h / 2 },
        ].map((p) => new Phaser.Math.Vector2(p.x, p.y));
        const g = this.add.graphics();
        g.fillStyle(COLORS.crown, 1).fillPoints(pts, true);
        g.lineStyle(4, COLORS.crownEdge, 1).strokePoints(pts, true);
        const c = this.add.container(0, 0, [g]);
        c.setSize(w, h);
        return c;
      }

      /** 공개 진행을 알린다 (E2E가 본다) */
      private report(winners?: PlayerId[]) {
        ctx.events.emit("reveal", {
          total: this.seats.length,
          flipped: this.flipped,
          drawn: this.seats.filter((s) => s.path !== null).map((s) => s.card.playerId),
          ...(winners === undefined ? {} : { done: true, winners }),
        });
      }
    },
};
