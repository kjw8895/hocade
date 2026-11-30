// 만국기 씬 (M5-12). 외우기 동안 정답 국기를 한 장씩 화면 가득 보여 주고, 고르기에서 국기 카드 격자·제출 버튼을 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버가 보내 주지 않는다. 같은 시드로 같은 판을 만드는 쪽이 클라이언트다 (ARCHITECTURE §5.2b):
// rules.board(createRng(ctx.seed), cfg). 선택이 바뀔 때마다 { q, a: { cards } }를, 제출은 submit을 붙여 보낸다.
// 국기 그림은 판에 나온 것만 불러온다 (flagUrls.ts, flag-icons MIT).
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { FLAG_URLS } from "./flagUrls";
import { manifest } from "./manifest";
import { rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/**
 * 고르기 화면을 외우기 끝보다 조금 늦게 연다. 서버는 받은 시각으로 외우기 전 수를 버리므로
 * 시계 차이로 첫 선택이 버려지지 않게 한다
 */
const PICK_MARGIN_MS = 200;

/** 외우기 국기 (4:3) */
const BIG = { w: 640, h: 480, y: 560 };
/** 국기 카드 격자: 5열 */
const COLS = 5;
const CARD = { w: 136, h: 102, gap: 8, top: 190 };
const SUBMIT = { x: W / 2, y: H - 190, w: 420, h: 120 };

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg[manifest.stage],
  edge: SCENE_UI.button.panel,
  /** 고른 카드: 빨간 동그라미 (빨간 국기 위에서도 보이게 흰 테두리를 깐다) */
  picked: 0xe53935,
  pickedRim: 0xffffff,
  dot: 0xc9c1ad,
  dotOn: SCENE_UI.button.panel,
  button: SCENE_UI.button.panel,
  buttonOff: 0x9aa1b0,
};

const TEXT = { ink: "#1f2433", dim: "#5b6272", white: SCENE_UI.text.on };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class FlagsScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board = rules.board(createRng(ctx.seed), this.cfg);
      /** 플레이 시작 (performance.now 기준). 없으면 씬이 만들어진 순간 */
      private start = ctx.startedAt ?? performance.now();
      private picked: number[] = [];
      private submitted = false;
      /** 보낸 수의 순번 */
      private q = 0;
      private phase: "memorize" | "pick" = "memorize";
      private shown = -1;
      /** 외우기를 처음 그린 시각(플레이 시작 기준 ms). 씬 로딩에 걸린 시간만큼 0보다 크다 */
      private memoFrom: number | null = null;
      private bigFlag!: Phaser.GameObjects.Image;
      private bigEdge!: Phaser.GameObjects.Graphics;
      private dots!: Phaser.GameObjects.Graphics;
      private title!: Phaser.GameObjects.Text;
      private memoObjects: Phaser.GameObjects.GameObject[] = [];
      private pickObjects: Phaser.GameObjects.GameObject[] = [];
      private cardEdges: Phaser.GameObjects.Graphics[] = [];
      private submitBox!: Phaser.GameObjects.Graphics;
      private submitText!: Phaser.GameObjects.Text;

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 판에 나온 국기만. 외우기에서 크게 보여 주므로 큰 크기로 그려 두고 카드에서는 줄여 쓴다
        for (const code of this.board.cards) {
          this.load.svg(code, FLAG_URLS[code]!, { width: BIG.w, height: BIG.h });
        }
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.title = this.add
          .text(W / 2, 110, "", {
            fontFamily: "sans-serif",
            fontSize: "48px",
            fontStyle: "bold",
            color: TEXT.ink,
          })
          .setOrigin(0.5);
        this.buildMemorize();
        this.buildPick();
        this.setPhase("memorize");
      }

      private elapsed() {
        return performance.now() - this.start;
      }

      override update() {
        const t = this.elapsed();
        if (this.phase === "memorize") {
          if (t >= this.cfg.memorizeMs + PICK_MARGIN_MS) {
            this.setPhase("pick");
          } else {
            // 1번 → 2번 → … → 5번을 cfg.laps번. 씬이 뜬 뒤 남은 외우기 시간을 똑같이 나눈다
            // (로딩이 늦어도 첫 장만 짧아지지 않게, 로딩이 없으면 한 장 cfg.showMs).
            // 마지막 장은 고르기가 열릴 때까지 남겨 둔다
            this.memoFrom ??= Math.max(0, t);
            const n = this.board.answers.length;
            const slots = n * this.cfg.laps;
            const slot = (this.cfg.memorizeMs - this.memoFrom) / slots;
            const step =
              slot > 0 ? Math.min(Math.floor((t - this.memoFrom) / slot), slots - 1) : slots - 1;
            this.showAnswer(Math.max(0, step) % n);
          }
        }
      }

      // ── 외우기 ──────────────────────────────────────────

      private buildMemorize() {
        this.bigEdge = this.add.graphics();
        this.bigFlag = this.add
          .image(W / 2, BIG.y, this.board.answers[0]!)
          .setDisplaySize(BIG.w, BIG.h);
        this.dots = this.add.graphics();
        this.memoObjects.push(this.bigEdge, this.bigFlag, this.dots);
      }

      /** i번 정답 국기를 화면 가득. 아래 점으로 몇 번째인지 알려 준다 (나라 이름은 보여 주지 않는다) */
      private showAnswer(i: number) {
        if (this.shown === i) return;
        this.shown = i;
        this.bigFlag.setTexture(this.board.answers[i]!).setDisplaySize(BIG.w, BIG.h);
        this.bigEdge
          .clear()
          .lineStyle(8, COLORS.edge, 1)
          .strokeRect(W / 2 - BIG.w / 2, BIG.y - BIG.h / 2, BIG.w, BIG.h);
        const n = this.board.answers.length;
        this.dots.clear();
        for (let k = 0; k < n; k++) {
          this.dots
            .fillStyle(k === i ? COLORS.dotOn : COLORS.dot, 1)
            .fillCircle(W / 2 + (k - (n - 1) / 2) * 44, BIG.y + BIG.h / 2 + 70, k === i ? 14 : 10);
        }
      }

      // ── 고르기 ──────────────────────────────────────────

      private cardPos(i: number) {
        const rowW = COLS * CARD.w + (COLS - 1) * CARD.gap;
        return {
          x: (W - rowW) / 2 + (i % COLS) * (CARD.w + CARD.gap),
          y: CARD.top + Math.floor(i / COLS) * (CARD.h + CARD.gap),
        };
      }

      private buildPick() {
        this.board.cards.forEach((code, i) => {
          const { x, y } = this.cardPos(i);
          const img = this.add
            .image(x + CARD.w / 2, y + CARD.h / 2, code)
            .setDisplaySize(CARD.w, CARD.h);
          const edge = this.add.graphics();
          this.cardEdges.push(edge);
          const zone = this.add
            .zone(x, y, CARD.w, CARD.h)
            .setOrigin(0, 0)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.toggle(i));
          this.pickObjects.push(img, edge, zone);
        });
        this.submitBox = this.add.graphics();
        this.submitText = this.add
          .text(SUBMIT.x, SUBMIT.y, "", {
            fontFamily: "sans-serif",
            fontSize: "52px",
            fontStyle: "bold",
            color: TEXT.white,
          })
          .setOrigin(0.5);
        const submitZone = this.add
          .zone(SUBMIT.x - SUBMIT.w / 2, SUBMIT.y - SUBMIT.h / 2, SUBMIT.w, SUBMIT.h)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", () => this.submit());
        this.pickObjects.push(this.submitBox, this.submitText, submitZone);
      }

      private setPhase(phase: "memorize" | "pick") {
        this.phase = phase;
        for (const o of this.memoObjects)
          (o as Phaser.GameObjects.Image).setVisible(phase === "memorize");
        for (const o of this.pickObjects)
          (o as Phaser.GameObjects.Image).setVisible(phase === "pick");
        this.title.setText(ctx.t(phase === "memorize" ? "memorize" : "pick"));
        if (phase === "memorize") this.showAnswer(0);
        else this.redraw();
      }

      /** 고르기·해제. 5장을 골랐으면 하나를 풀어야 다른 카드를 고를 수 있다 */
      private toggle(i: number) {
        if (this.phase !== "pick" || this.submitted) return;
        if (this.picked.includes(i)) this.picked = this.picked.filter((c) => c !== i);
        else if (this.picked.length < this.cfg.answers) this.picked = [...this.picked, i];
        else return;
        this.send(false);
      }

      /** 제출하면 바꿀 수 없다. 5장보다 적게 골라도 낼 수 있다 */
      private submit() {
        if (this.phase !== "pick" || this.submitted) return;
        this.submitted = true;
        this.send(true);
      }

      /** 선택 전체를 보낸다 (선택이 바뀔 때마다 서버에 알린다, docs/GAMES.md) */
      private send(submit: boolean) {
        ctx.net.send({ q: this.q, a: { cards: this.picked, ...(submit ? { submit: true } : {}) } });
        this.q += 1;
        this.redraw();
      }

      private redraw() {
        this.cardEdges.forEach((g, i) => {
          const { x, y } = this.cardPos(i);
          const on = this.picked.includes(i);
          g.clear().lineStyle(3, COLORS.edge, 1).strokeRect(x, y, CARD.w, CARD.h);
          if (on) {
            const cx = x + CARD.w / 2;
            const cy = y + CARD.h / 2;
            const r = CARD.h / 2 - 4;
            g.lineStyle(16, COLORS.pickedRim, 1).strokeCircle(cx, cy, r);
            g.lineStyle(9, COLORS.picked, 1).strokeCircle(cx, cy, r);
          }
        });
        this.submitBox
          .clear()
          .fillStyle(this.submitted ? COLORS.buttonOff : COLORS.button, 1)
          .fillRoundedRect(
            SUBMIT.x - SUBMIT.w / 2,
            SUBMIT.y - SUBMIT.h / 2,
            SUBMIT.w,
            SUBMIT.h,
            24,
          );
        this.submitText.setText(
          this.submitted
            ? ctx.t("submitted")
            : ctx.t("submit", { picked: this.picked.length, total: this.cfg.answers }),
        );
      }
    },
};
