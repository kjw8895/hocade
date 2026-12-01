// 순서대로 콕 씬 (M5-14). 캔버스 안에는 "다음 숫자"와 4×5 숫자 타일만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버가 보내 주지 않는다. 같은 시드로 같은 판을 만드는 쪽이 클라이언트다 (ARCHITECTURE §5.2b):
// rules.board(createRng(ctx.seed), cfg). 누를 때마다 { q, a: 자리 }를 보내고, 결과는 같은 rules.move로 바로 반영한다.
//
// 맞힘·틀림 모션은 입력을 막지 않는다 (docs/GAMES.md "틀린 뒤에 입력이 막히는 시간은 없다").
// 돌던 모션은 그 타일을 다시 누르면 그 자리에서 끝내고 새로 시작한다. 점수는 보여 주지 않는다.
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { type NumberOrderPlay, rules, tileNumber } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 타일 격자 (4열 × 5행, 엄지가 닿는 아래쪽) */
const TILE = { size: 150, gap: 14, top: 420 };

/** 맞힘: 톡 커졌다 돌아온다 */
const POP_MS = 140;
const POP_SCALE = 1.14;
/** 틀림: 잠깐 빨갛게 흔들린다 */
const SHAKE_MS = 180;
const SHAKE_PX = 12;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색"). 편 가르기·만국기와 같은 톤 */
  bg: SCENE_UI.bg[manifest.stage],
  /** 타일은 앱 UI와 같은 어두운 톤 (SPEC Q50) */
  tile: SCENE_UI.button.panel,
  wrong: 0xd94a4f,
};

const TEXT = { ink: "#1f2433", dim: "#5b6272", tile: SCENE_UI.text.on };

interface Tile {
  box: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  x: number;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class NumberOrderScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board = rules.board(createRng(ctx.seed), this.cfg);
      private play: NumberOrderPlay = rules.start();
      /** 보낸 수의 순번 */
      private q = 0;
      private tiles: Tile[] = [];
      private nextText!: Phaser.GameObjects.Text;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.add
          .text(W / 2, 170, ctx.t("next"), {
            fontFamily: "sans-serif",
            fontSize: "44px",
            color: TEXT.dim,
          })
          .setOrigin(0.5);
        this.nextText = this.add
          .text(W / 2, 290, "", {
            fontFamily: "sans-serif",
            fontSize: "150px",
            fontStyle: "bold",
            color: TEXT.ink,
          })
          .setOrigin(0.5);
        this.buildTiles();
        this.redraw();
      }

      private tileCenter(i: number) {
        const cols = this.cfg.cols;
        const rowW = cols * TILE.size + (cols - 1) * TILE.gap;
        return {
          x: (W - rowW) / 2 + (i % cols) * (TILE.size + TILE.gap) + TILE.size / 2,
          y: TILE.top + Math.floor(i / cols) * (TILE.size + TILE.gap) + TILE.size / 2,
        };
      }

      private buildTiles() {
        for (let i = 0; i < this.cfg.tiles; i++) {
          const { x, y } = this.tileCenter(i);
          const bg = this.add.graphics();
          const text = this.add
            .text(0, 0, "", {
              fontFamily: "sans-serif",
              fontSize: "64px",
              fontStyle: "bold",
              color: TEXT.tile,
            })
            .setOrigin(0.5);
          const box = this.add.container(x, y, [bg, text]);
          box
            .setSize(TILE.size, TILE.size)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.press(i));
          const tile = { box, bg, text, x };
          this.fill(tile, COLORS.tile);
          this.tiles.push(tile);
        }
      }

      /** 누른 자리 하나: 보내고, 같은 규칙으로 바로 반영한다 (정답 여부는 클라이언트도 안다, ARCHITECTURE §7) */
      private press(i: number) {
        const before = this.play;
        ctx.net.send({ q: this.q, a: i });
        this.q += 1;
        this.play = rules.move(this.board, before, i, 0, this.cfg);
        this.redraw();
        const correct = this.play.correct > before.correct;
        if (correct) this.pop(i);
        else this.shake(i);
        ctx.sound?.play(correct ? "correct" : "wrong");
      }

      private redraw() {
        this.nextText.setText(String(this.play.next));
        this.tiles.forEach((t, i) => t.text.setText(String(tileNumber(this.board, this.play, i))));
      }

      /** 타일 바탕 (가운데 기준 둥근 사각형) */
      private fill(t: Tile, color: number) {
        t.bg
          .clear()
          .fillStyle(color, 1)
          .fillRoundedRect(-TILE.size / 2, -TILE.size / 2, TILE.size, TILE.size, 22);
      }

      /** 돌던 모션을 그 자리에서 끝낸다. 연타해도 입력이 씹히지 않게 하는 지점이다 */
      private settle(t: Tile) {
        this.tweens.killTweensOf(t.box);
        t.box.setScale(1).setX(t.x);
        this.fill(t, COLORS.tile);
      }

      private pop(i: number) {
        const t = this.tiles[i]!;
        this.settle(t);
        t.box.setScale(POP_SCALE);
        this.tweens.add({ targets: t.box, scale: 1, duration: POP_MS, ease: "Quad.easeOut" });
      }

      private shake(i: number) {
        const t = this.tiles[i]!;
        this.settle(t);
        this.fill(t, COLORS.wrong);
        this.tweens.add({
          targets: t.box,
          x: { from: t.x - SHAKE_PX, to: t.x + SHAKE_PX },
          duration: SHAKE_MS / 4,
          yoyo: true,
          repeat: 1,
          onComplete: () => this.settle(t),
        });
      }
    },
};
