// template-board 씬. 외우기 동안 정답을 보여 주고, 고르기에서 카드 격자·제출 버튼을 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버가 보내 주지 않는다. 같은 시드로 같은 판을 만드는 쪽이 클라이언트다 (ARCHITECTURE §5.2b):
// rules.board(createRng(ctx.seed), cfg). 판이 인원에 따라 달라지면 세 번째 인자로 ctx.playerCount(경기 시작 인원)를 넘긴다.
// 수는 바뀔 때마다 { q, a }로 보낸다 (q = 보낸 수의 순번).
// 남의 수가 내 화면에도 보여야 하면 rules에 shared·share를 두고 ctx.net.onSnapshot으로 공유 판을 받아 그린다 (§5.2b, §7.2)
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

const COLS = 3;
const CARD = { w: 190, h: 130, gap: 24, top: 260 };
const SUBMIT = { x: W / 2, y: H - 170, w: 360, h: 120 };

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg.light,
  card: 0xfbf8f0,
  edge: SCENE_UI.button.panel,
  picked: 0xe8b030,
  button: SCENE_UI.button.panel,
  buttonOff: 0x9aa1b0,
};

const TEXT = { ink: "#1f2433", white: SCENE_UI.text.on };

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TemplateBoardScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board = rules.board(createRng(ctx.seed), this.cfg);
      /** 플레이 시작 (performance.now 기준) */
      private start = ctx.startedAt ?? performance.now();
      private picked: number[] = [];
      private submitted = false;
      /** 보낸 수의 순번 */
      private q = 0;
      private phase: "memorize" | "pick" = "memorize";
      private memo!: Phaser.GameObjects.Text;
      private cards: { g: Phaser.GameObjects.Graphics; t: Phaser.GameObjects.Text }[] = [];
      private submitBox!: Phaser.GameObjects.Graphics;
      private submitText!: Phaser.GameObjects.Text;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.memo = this.add
          .text(W / 2, H / 2 - 100, this.board.answers.map((i) => this.board.cards[i]).join("  "), {
            fontFamily: "sans-serif",
            fontSize: "120px",
            fontStyle: "bold",
            color: TEXT.ink,
          })
          .setOrigin(0.5);
        this.buildCards();
        this.buildSubmit();
        this.setPhase(this.elapsed() >= this.cfg.memorizeMs ? "pick" : "memorize");
      }

      private elapsed() {
        return performance.now() - this.start;
      }

      override update() {
        if (this.phase === "memorize" && this.elapsed() >= this.cfg.memorizeMs) {
          this.setPhase("pick");
        }
      }

      private setPhase(phase: "memorize" | "pick") {
        this.phase = phase;
        this.memo.setVisible(phase === "memorize");
        for (const c of this.cards) {
          c.g.setVisible(phase === "pick");
          c.t.setVisible(phase === "pick");
        }
        this.submitBox.setVisible(phase === "pick");
        this.submitText.setVisible(phase === "pick");
        this.redraw();
      }

      private cardPos(i: number) {
        const rowW = COLS * CARD.w + (COLS - 1) * CARD.gap;
        return {
          x: (W - rowW) / 2 + (i % COLS) * (CARD.w + CARD.gap),
          y: CARD.top + Math.floor(i / COLS) * (CARD.h + CARD.gap),
        };
      }

      private buildCards() {
        this.board.cards.forEach((n, i) => {
          const { x, y } = this.cardPos(i);
          const g = this.add.graphics();
          const t = this.add
            .text(x + CARD.w / 2, y + CARD.h / 2, String(n), {
              fontFamily: "sans-serif",
              fontSize: "64px",
              fontStyle: "bold",
              color: TEXT.ink,
            })
            .setOrigin(0.5);
          this.cards.push({ g, t });
          this.add
            .zone(x, y, CARD.w, CARD.h)
            .setOrigin(0, 0)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.toggle(i));
        });
      }

      private buildSubmit() {
        this.submitBox = this.add.graphics();
        this.submitText = this.add
          .text(SUBMIT.x, SUBMIT.y, "", {
            fontFamily: "sans-serif",
            fontSize: "56px",
            fontStyle: "bold",
            color: TEXT.white,
          })
          .setOrigin(0.5);
        this.add
          .zone(SUBMIT.x - SUBMIT.w / 2, SUBMIT.y - SUBMIT.h / 2, SUBMIT.w, SUBMIT.h)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", () => this.submit());
      }

      /** 고르기·해제. 다 골랐으면 하나를 풀어야 다른 카드를 고를 수 있다 */
      private toggle(i: number) {
        if (this.phase !== "pick" || this.submitted) return;
        if (this.picked.includes(i)) this.picked = this.picked.filter((c) => c !== i);
        else if (this.picked.length < this.cfg.answers) this.picked = [...this.picked, i];
        else return;
        this.send(false);
      }

      private submit() {
        if (this.phase !== "pick" || this.submitted) return;
        this.submitted = true;
        this.send(true);
      }

      /** 선택 전체를 보낸다 (순서가 꼬여도 마지막 수가 맞다) */
      private send(submit: boolean) {
        ctx.net.send({ q: this.q, a: { cards: this.picked, ...(submit ? { submit: true } : {}) } });
        this.q += 1;
        this.redraw();
      }

      private redraw() {
        this.cards.forEach(({ g }, i) => {
          const { x, y } = this.cardPos(i);
          const on = this.picked.includes(i);
          g.clear()
            .fillStyle(COLORS.card, 1)
            .fillRoundedRect(x, y, CARD.w, CARD.h, 18)
            .lineStyle(on ? 10 : 4, on ? COLORS.picked : COLORS.edge, 1)
            .strokeRoundedRect(x, y, CARD.w, CARD.h, 18);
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
