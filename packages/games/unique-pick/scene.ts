// 눈치 숫자 씬 (M5-63, docs/GAMES.md "눈치 숫자 › 화면"). 고르기: 숫자 격자 A안 + 내 선택 + 가리기 버튼.
// 공개(라운드 결과 앞 10초, SPEC M5-62): 공용 캐릭터가 나란히 서서 머리 위 카드를 한 명씩 뒤집고, 1등에게 왕관.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판이 없다. 고를 때마다 숫자 하나를 { q, a }로 보낸다 (q = 보낸 수의 순번). 공개 순서·도장은 reveal.ts가 정한다.
// 가리기는 "hidden", 공개 진행은 "reveal"로 ctx.events에 알린다 (E2E가 캔버스 글자 대신 본다)
import type { GameScene, GameSceneContext, RankEntry } from "@hocade/shared";
import { PLAYER_COLORS, SCENE_UI } from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_H, FIGURE_ORIGIN, FIGURE_W, frameName } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import {
  flipIntervalMs,
  REVEAL_LEAD_MS,
  revealOrder,
  seatRows,
  winnerOf,
  type RevealCard,
} from "./reveal";
import { pickRange } from "./rules";

const ATLAS = "unique-pick";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 세로 기준 디자인 해상도(720×1280). GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 숫자 격자: 4열, 12명이면 3줄 (시안 A안). 칸이 모자란 줄은 가운데 맞춤 */
const GRID = { cols: 4, cell: 136, gap: 20, top: 390 };
/** 내 선택·가리기 버튼 (격자 아래) */
const MINE = { x: W / 2 - 140, label: 950, number: 1060, changed: 1170 };
const HIDE = { x: W / 2 + 150, y: 1050, w: 240, h: 124 };
/** 가린 채로 바꿨을 때 칸 전체가 한 번 깜빡이는 시간·"바꿨어요"가 보이는 시간 */
const FLASH_MS = 260;
const CHANGED_MS = 900;
/** 카드 뒤집기 (가로로 접혔다 펴짐) 반쪽 시간 */
const FLIP_HALF_MS = 110;

const COLORS = {
  bg: SCENE_UI.bg[manifest.stage],
  cell: 0xfbf8f0,
  cellEdge: SCENE_UI.button.panel,
  picked: SCENE_UI.accent,
  ink: 0x1f2433,
  panel: SCENE_UI.button.panel,
  cardBack: SCENE_UI.button.panel,
  cardFace: 0xffffff,
  cardNone: 0xc9c3b4,
  taken: 0xd94a4f,
  crown: 0xffc93c,
  crownEdge: 0xc7921b,
  flash: 0xffffff,
};
const TEXT = {
  ink: "#1f2433",
  soft: "#5b6275",
  on: SCENE_UI.text.on,
  none: "#5b6275",
  taken: "#d94a4f",
};
const FONT = "sans-serif";

interface Seat {
  card: RevealCard;
  sprite: Phaser.GameObjects.Image;
  colorIndex: number;
  nickname: string;
  /** 카드 (뒤집을 때 가로로 접는다) */
  box: Phaser.GameObjects.Container;
  face: Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  band: Phaser.GameObjects.Container;
  cardW: number;
  cardH: number;
  open: boolean;
  stamped: boolean;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class UniquePickScene extends Phaser.Scene {
      /** 고를 수 있는 가장 큰 숫자 (참가자 수, 혼자면 3) */
      private range = pickRange(ctx.players.length);
      private pick: number | null = null;
      private hidden = false;
      /** 보낸 수의 순번 */
      private q = 0;
      private phase: "pick" | "reveal" = "pick";
      private prevAction1 = false;
      private pickLayer!: Phaser.GameObjects.Container;
      private cells: { g: Phaser.GameObjects.Graphics; t: Phaser.GameObjects.Text }[] = [];
      private mineNumber!: Phaser.GameObjects.Text;
      private changed!: Phaser.GameObjects.Text;
      private hideBox!: Phaser.GameObjects.Graphics;
      private hideText!: Phaser.GameObjects.Text;
      private flash!: Phaser.GameObjects.Rectangle;
      private seats: Seat[] = [];
      /** 공개 순서 (revealOrder) */
      private order: RevealCard[] = [];
      private flipped = 0;
      /** 공개 진행: 순위를 받은 시각(performance.now)부터 실제 시계로 잰다 */
      private reveal: {
        at: number;
        interval: number;
        winner: RankEntry | null;
        title: Phaser.GameObjects.Text;
        sub: Phaser.GameObjects.Text;
        done: boolean;
      } | null = null;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      preload() {
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.pickLayer = this.add.container(0, 0);
        this.buildGuide();
        this.buildGrid();
        this.buildMine();
        this.redraw();
        this.unsubscribe = ctx.reveal?.onRanking((ranking) => this.startReveal(ranking));
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
      }

      override update() {
        const input = ctx.input.read();
        if (this.phase === "reveal") return this.tickReveal();
        if (this.phase !== "pick") return;
        for (const dir of input.dirs ?? []) {
          if (dir === "left") this.choose(this.pick === null ? this.range : this.pick - 1);
          if (dir === "right") this.choose(this.pick === null ? 1 : this.pick + 1);
        }
        // Space(J): 누른 순간 한 번 (짧게 눌러 프레임 사이에 뗀 것은 action1At으로 잡힌다)
        const held = input.action1 === true;
        if (input.action1At !== undefined || (held && !this.prevAction1)) this.toggleHide();
        this.prevAction1 = held;
      }

      // ── 고르기 ──────────────────────────────────────

      private text(x: number, y: number, s: string, size: number, color: string, bold = true) {
        return this.add
          .text(x, y, s, {
            fontFamily: FONT,
            fontSize: `${size}px`,
            fontStyle: bold ? "bold" : "normal",
            color,
            align: "center",
          })
          .setOrigin(0.5);
      }

      private buildGuide() {
        this.pickLayer.add([
          this.text(W / 2, 170, ctx.t("guide1"), 54, TEXT.ink),
          this.text(W / 2, 240, ctx.t("guide2"), 54, TEXT.ink),
          this.text(W / 2, 310, ctx.t("guideSub"), 30, TEXT.soft, false),
        ]);
      }

      /** 칸 n(1부터)의 왼쪽 위 */
      private cellPos(n: number) {
        const i = n - 1;
        const row = Math.floor(i / GRID.cols);
        const inRow = Math.min(GRID.cols, this.range - row * GRID.cols);
        const rowW = inRow * GRID.cell + (inRow - 1) * GRID.gap;
        return {
          x: (W - rowW) / 2 + (i % GRID.cols) * (GRID.cell + GRID.gap),
          y: GRID.top + row * (GRID.cell + GRID.gap),
        };
      }

      private buildGrid() {
        for (let n = 1; n <= this.range; n++) {
          const { x, y } = this.cellPos(n);
          const g = this.add.graphics();
          const t = this.text(x + GRID.cell / 2, y + GRID.cell / 2, String(n), 64, TEXT.ink);
          const zone = this.add
            .zone(x, y, GRID.cell, GRID.cell)
            .setOrigin(0, 0)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.choose(n));
          this.cells.push({ g, t });
          this.pickLayer.add([g, t, zone]);
        }
        const rows = Math.ceil(this.range / GRID.cols);
        const gridH = rows * GRID.cell + (rows - 1) * GRID.gap;
        this.flash = this.add
          .rectangle(W / 2, GRID.top + gridH / 2, W - 40, gridH + 24, COLORS.flash, 1)
          .setAlpha(0);
        this.pickLayer.add(this.flash);
      }

      private buildMine() {
        this.mineNumber = this.text(MINE.x, MINE.number, "", 130, TEXT.ink);
        this.changed = this.text(MINE.x, MINE.changed, ctx.t("changed"), 32, TEXT.soft).setAlpha(0);
        this.hideBox = this.add.graphics();
        this.hideText = this.text(HIDE.x, HIDE.y, "", 44, TEXT.on);
        const zone = this.add
          .zone(HIDE.x - HIDE.w / 2, HIDE.y - HIDE.h / 2, HIDE.w, HIDE.h)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", () => this.toggleHide());
        this.pickLayer.add([
          this.text(MINE.x, MINE.label, ctx.t("mine"), 34, TEXT.soft),
          this.mineNumber,
          this.changed,
          this.hideBox,
          this.hideText,
          zone,
        ]);
      }

      /** 숫자를 고른다 (범위 밖은 무시, 같은 숫자면 보내지 않는다) */
      private choose(n: number) {
        if (this.phase !== "pick" || n < 1 || n > this.range || n === this.pick) return;
        this.pick = n;
        ctx.net.send({ q: this.q, a: n });
        this.q += 1;
        // 가린 채로 바꾸면 어느 칸인지 드러나지 않게 칸 전체가 깜빡이고 "바꿨어요"만 잠깐 보인다
        if (this.hidden) {
          this.tweens.killTweensOf([this.flash, this.changed]);
          this.flash.setAlpha(0.7);
          this.tweens.add({ targets: this.flash, alpha: 0, duration: FLASH_MS });
          this.changed.setAlpha(1);
          this.tweens.add({ targets: this.changed, alpha: 0, delay: CHANGED_MS, duration: 200 });
        }
        this.redraw();
      }

      private toggleHide() {
        if (this.phase !== "pick") return;
        this.hidden = !this.hidden;
        ctx.events.emit("hidden", this.hidden);
        this.redraw();
      }

      private redraw() {
        this.cells.forEach(({ g }, i) => {
          const n = i + 1;
          const { x, y } = this.cellPos(n);
          const on = !this.hidden && n === this.pick;
          g.clear()
            .fillStyle(on ? COLORS.picked : COLORS.cell, 1)
            .fillRoundedRect(x, y, GRID.cell, GRID.cell, 22)
            .lineStyle(on ? 7 : 3, on ? COLORS.ink : COLORS.cellEdge, 1)
            .strokeRoundedRect(x, y, GRID.cell, GRID.cell, 22);
        });
        this.mineNumber.setText(this.hidden ? "?" : this.pick === null ? "-" : String(this.pick));
        this.hideBox
          .clear()
          .fillStyle(COLORS.panel, 1)
          .fillRoundedRect(HIDE.x - HIDE.w / 2, HIDE.y - HIDE.h / 2, HIDE.w, HIDE.h, 26);
        this.hideText.setText(ctx.t(this.hidden ? "show" : "hide"));
      }

      // ── 공개 ────────────────────────────────────────

      private startReveal(ranking: readonly RankEntry[]) {
        if (this.phase === "reveal" || ranking.length === 0) return;
        this.phase = "reveal";
        this.pickLayer.setVisible(false);
        this.tweens.killAll();

        const title = this.text(W / 2, 150, ctx.t("revealTitle"), 56, TEXT.ink);
        const sub = this.text(W / 2, 220, "", 32, TEXT.soft, false);
        const cards = revealOrder(ranking, ctx.seed);
        this.order = cards;
        this.buildSeats(cards);
        this.report();

        this.reveal = {
          at: performance.now(),
          interval: flipIntervalMs(cards.length),
          winner: winnerOf(ranking),
          title,
          sub,
          done: false,
        };
      }

      /**
       * 프레임마다: 받은 시각부터 지난 실제 시간만큼 카드를 뒤집고, 다 뒤집었으면 왕관.
       * Phaser 타이머(time.delayedCall)는 게임 시계라 프레임이 느린 기기에서 늘어져 공개 10초를 넘긴다 —
       * 실제 시계로 재면 프레임이 밀려도 한 프레임에 여러 장을 뒤집어 따라잡는다
       */
      private tickReveal() {
        const r = this.reveal;
        if (!r || r.done) return;
        const elapsed = performance.now() - r.at;
        while (this.flipped < this.order.length) {
          if (elapsed < REVEAL_LEAD_MS + this.flipped * r.interval) return;
          this.flipStep(this.flipped);
        }
        if (elapsed < REVEAL_LEAD_MS + this.order.length * r.interval) return;
        r.done = true;
        this.finish(r.winner, r.title, r.sub);
      }

      private buildSeats(cards: readonly RevealCard[]) {
        // 자리는 참가자 색 번호 순서 (공개 순서와 다르다). 방을 나간 사람은 ctx.players에 없을 수 있다
        const slots = cards.map((card, i) => {
          const p = ctx.players.find((s) => s.id === card.playerId);
          return { card, colorIndex: p?.index ?? i, nickname: p?.nickname ?? "?" };
        });
        slots.sort((a, b) => a.colorIndex - b.colorIndex);
        const rows = seatRows(slots.length);
        const perRow = Math.max(...rows);
        const slotW = Math.min(170, (W - 40) / perRow);
        const scale = Math.min(1.2, slotW / (FIGURE_W + 26));
        const cardW = Math.min(120, slotW - 16);
        const cardH = Math.round(cardW * 1.25);
        // 발 높이: 한 줄이면 가운데 아래, 두 줄이면 위·아래
        const feet = rows.length === 1 ? [900] : [640, 1080];
        let i = 0;
        rows.forEach((count, r) => {
          const rowW = count * slotW;
          for (let c = 0; c < count; c++, i++) {
            const slot = slots[i]!;
            const x = (W - rowW) / 2 + slotW * (c + 0.5);
            const footY = feet[r]!;
            const sprite = this.add
              .image(x, footY, ATLAS, frameName(slot.colorIndex % PLAYER_COLORS.length, "idle"))
              .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
              .setScale(scale);
            const nickname = this.text(x, footY + 32, slot.nickname, 26, TEXT.ink);
            nickname.setWordWrapWidth(slotW - 6).setMaxLines(1);
            const headTop = footY - FIGURE_ORIGIN.y * FIGURE_H * scale;
            const box = this.add.container(x, headTop - 14 - cardH / 2);
            const face = this.add.graphics();
            const label = this.text(0, 0, "?", Math.round(cardW * 0.52), TEXT.on);
            const band = this.buildBand(cardW, cardH);
            box.add([face, label, band]);
            const seat: Seat = {
              ...slot,
              sprite,
              box,
              face,
              label,
              band,
              cardW,
              cardH,
              open: false,
              stamped: false,
            };
            this.drawCard(seat);
            this.seats.push(seat);
          }
        });
      }

      /** 카드 아래 가장자리 빨간 "겹침" 띠 (숫자를 가리지 않는다) */
      private buildBand(cardW: number, cardH: number) {
        const bandH = Math.round(cardH * 0.24);
        const g = this.add
          .graphics()
          .fillStyle(COLORS.taken, 1)
          .fillRoundedRect(-cardW / 2, cardH / 2 - bandH, cardW, bandH, {
            tl: 0,
            tr: 0,
            bl: 14,
            br: 14,
          });
        const t = this.text(
          0,
          cardH / 2 - bandH / 2,
          ctx.t("eliminatedLabel"),
          Math.round(bandH * 0.62),
          TEXT.on,
        );
        return this.add.container(0, 0, [g, t]).setVisible(false);
      }

      private drawCard(seat: Seat) {
        const { cardW: w, cardH: h, face, label } = seat;
        face.clear();
        if (!seat.open) {
          face.fillStyle(COLORS.cardBack, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 14);
          label
            .setText("?")
            .setColor(TEXT.on)
            .setFontSize(Math.round(w * 0.52))
            .setY(0);
          return;
        }
        const pick = seat.card.pick;
        if (pick === null) {
          face.fillStyle(COLORS.cardNone, 1).fillRoundedRect(-w / 2, -h / 2, w, h, 14);
          label
            .setText(ctx.t("none"))
            .setColor(TEXT.none)
            .setFontSize(Math.round(w * 0.28));
          return;
        }
        const red = seat.stamped;
        face
          .fillStyle(COLORS.cardFace, 1)
          .fillRoundedRect(-w / 2, -h / 2, w, h, 14)
          .lineStyle(red ? 6 : 4, red ? COLORS.taken : COLORS.ink, 1)
          .strokeRoundedRect(-w / 2, -h / 2, w, h, 14);
        // 띠가 있으면 숫자를 띠 위 남은 자리 가운데로 올린다
        label
          .setText(String(pick))
          .setColor(red ? TEXT.taken : TEXT.ink)
          .setFontSize(Math.round(w * 0.56))
          .setY(red ? -h * 0.12 : 0);
        seat.band.setVisible(red);
      }

      /**
       * k번째 카드를 뒤집고, 이번 단계에 도장이 찍히는 카드(앞서 열린 같은 숫자 포함)에 도장.
       * 상태(열림·도장·뒤집은 수)는 바로 정하고, 앞면은 접힌 순간(애니메이션 가운데)에 그린다
       */
      private flipStep(k: number) {
        this.flipped = k + 1;
        const seat = this.seats.find((s) => s.card === this.order[k]);
        if (!seat) return;
        seat.open = true;
        seat.stamped = seat.card.stampAt !== null && seat.card.stampAt <= k;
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
        // 두 번째 카드가 열리는 순간 이미 열린 같은 숫자 카드에도 찍는다
        for (const other of this.seats) {
          if (other === seat || !other.open || other.stamped) continue;
          if (other.card.stampAt === k) {
            other.stamped = true;
            this.drawCard(other);
            other.band.setScale(1.4);
            this.tweens.add({ targets: other.band, scale: 1, duration: 180, ease: "Back.easeOut" });
          }
        }
        this.report();
      }

      private finish(
        winner: RankEntry | null,
        title: Phaser.GameObjects.Text,
        sub: Phaser.GameObjects.Text,
      ) {
        const seat = winner ? this.seats.find((s) => s.card.playerId === winner.playerId) : null;
        if (!seat) {
          title.setText(ctx.t("noWinner"));
          this.report(null);
          return;
        }
        title.setText(ctx.t("winner", { name: seat.nickname }));
        if (seat.card.pick !== null) sub.setText(ctx.t("winnerSub", { n: seat.card.pick }));
        seat.sprite.setFrame(frameName(seat.colorIndex % PLAYER_COLORS.length, "cheer"));
        const crown = this.crown(seat.cardW * 0.7);
        const targetY = seat.box.y - seat.cardH / 2 - crown.height * 0.4;
        crown.setPosition(seat.box.x, -80);
        this.tweens.add({ targets: crown, y: targetY, duration: 600, ease: "Bounce.easeOut" });
        this.report(seat.card.playerId);
      }

      /** 왕관 (금색 세 봉우리) */
      private crown(w: number) {
        const h = w * 0.7;
        const g = this.add.graphics();
        const pts = [
          { x: -w / 2, y: h / 2 },
          { x: -w / 2, y: -h / 4 },
          { x: -w / 4, y: h / 8 },
          { x: 0, y: -h / 2 },
          { x: w / 4, y: h / 8 },
          { x: w / 2, y: -h / 4 },
          { x: w / 2, y: h / 2 },
        ].map((p) => new Phaser.Math.Vector2(p.x, p.y));
        g.fillStyle(COLORS.crown, 1).fillPoints(pts, true);
        g.lineStyle(4, COLORS.crownEdge, 1).strokePoints(pts, true);
        const c = this.add.container(0, 0, [g]);
        c.setSize(w, h);
        return c;
      }

      /** 공개 진행을 알린다 (E2E가 본다) */
      private report(winner?: string | null) {
        ctx.events.emit("reveal", {
          total: this.seats.length,
          flipped: this.flipped,
          stamped: this.seats.filter((s) => s.stamped).map((s) => s.card.playerId),
          ...(winner === undefined ? {} : { done: true, winner }),
        });
      }
    },
};
