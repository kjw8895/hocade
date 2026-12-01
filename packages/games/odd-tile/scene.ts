// 다른 색 한 칸 씬 (M5-59, 화면 시안 C안). 캔버스 안에는 진행 점 12개와 지금 판의 칸만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 판은 서버가 보내 주지 않는다. 같은 시드로 같은 판을 만드는 쪽이 클라이언트다 (ARCHITECTURE §5.2b):
// rules.board(createRng(ctx.seed), cfg). 누를 때마다 { q, a: 칸 번호 }를 보내고, 결과는 같은 rules.move로 바로 반영한다.
// 기록(초)은 서버가 받은 시각으로 정하므로 씬은 보여 주지 않는다 (라운드 결과에서 본다).
//
// 맞힘·틀림 모션은 입력을 막지 않는다 (docs/GAMES.md "모션은 입력을 막지 않는다").
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { type OddTileLevel, type OddTilePlay, rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;

/** 진행 점 12개 (위쪽) */
const DOTS = { y: 230, r: 14, gap: 18 };
/** 칸 판: 패널 없이 정사각형 영역에 칸만 깐다 */
const GRID = { size: 640, top: 360 };

/** 맞힘: 다음 판이 톡 커지며 나타난다 */
const POP_MS = 160;
const POP_FROM = 0.92;
/** 틀림: 빨간 테두리로 흔들리고 감점 글이 떠오른다 */
const SHAKE_MS = 180;
const SHAKE_PX = 10;
const FLOAT_MS = 700;
const FLOAT_PX = 60;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg[manifest.stage],
  dot: 0x1f2433,
  dotOn: SCENE_UI.accent,
  wrong: 0xd94a4f,
};

const TEXT = { ink: "#1f2433", dim: "#5b6272", wrong: "#d94a4f" };

/** 칸 간격: 판이 커지면 줄인다 */
const gapOf = (size: number) => (size <= 3 ? 16 : size <= 5 ? 12 : 10);

interface Tile {
  box: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Graphics;
  x: number;
  color: number;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class OddTileScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      private board = rules.board(createRng(ctx.seed), this.cfg);
      private play: OddTilePlay = rules.start();
      /** 보낸 수의 순번 */
      private q = 0;
      private grid!: Phaser.GameObjects.Container;
      private tiles: Tile[] = [];
      private dots: Phaser.GameObjects.Graphics[] = [];
      private tileSize = 0;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.buildDots();
        this.grid = this.add.container(W / 2, GRID.top + GRID.size / 2);
        this.buildLevel(false);
      }

      private buildDots() {
        const n = this.board.levels.length;
        const rowW = n * DOTS.r * 2 + (n - 1) * DOTS.gap;
        for (let k = 0; k < n; k++) {
          const g = this.add.graphics();
          g.setPosition((W - rowW) / 2 + DOTS.r + k * (DOTS.r * 2 + DOTS.gap), DOTS.y);
          this.dots.push(g);
        }
        this.redrawDots();
      }

      private redrawDots() {
        this.dots.forEach((g, k) => {
          const on = k < this.play.solved;
          g.clear()
            .fillStyle(on ? COLORS.dotOn : COLORS.dot, on ? 1 : 0.18)
            .fillCircle(0, 0, DOTS.r);
        });
      }

      /** 지금 판의 칸을 새로 깐다. pop이면 판 전체가 톡 커지며 나타난다 */
      private buildLevel(pop: boolean) {
        this.grid.removeAll(true);
        this.tiles = [];
        const level = this.board.levels[this.play.solved];
        if (!level) return;
        const gap = gapOf(level.size);
        this.tileSize = (GRID.size - (level.size - 1) * gap) / level.size;
        const half = GRID.size / 2;
        for (let i = 0; i < level.size * level.size; i++) {
          const x = -half + (i % level.size) * (this.tileSize + gap) + this.tileSize / 2;
          const y = -half + Math.floor(i / level.size) * (this.tileSize + gap) + this.tileSize / 2;
          const bg = this.add.graphics();
          const box = this.add.container(x, y, [bg]);
          box
            .setSize(this.tileSize, this.tileSize)
            .setInteractive({ useHandCursor: true })
            .on("pointerdown", () => this.press(i));
          const tile = { box, bg, x, color: colorOf(level, i) };
          this.fill(tile, false);
          this.grid.add(box);
          this.tiles.push(tile);
        }
        this.tweens.killTweensOf(this.grid);
        this.grid.setScale(1);
        if (pop) {
          this.grid.setScale(POP_FROM);
          this.tweens.add({ targets: this.grid, scale: 1, duration: POP_MS, ease: "Quad.easeOut" });
        }
      }

      /** 누른 칸 하나: 보내고, 같은 규칙으로 바로 반영한다 (정답 여부는 클라이언트도 안다, ARCHITECTURE §7) */
      private press(i: number) {
        const before = this.play;
        if (before.doneAtMs !== null) return;
        ctx.net.send({ q: this.q, a: i });
        this.q += 1;
        // 시각은 서버가 받은 시각으로 정한다. 씬은 다 풀었는지만 알면 되므로 0을 넣는다
        this.play = rules.move(this.board, before, i, 0);
        const correct = this.play.solved > before.solved;
        ctx.sound?.play(correct ? "correct" : "wrong");
        if (!correct) {
          this.shake(i);
          return;
        }
        this.redrawDots();
        if (this.play.doneAtMs !== null) this.showDone();
        else this.buildLevel(true);
      }

      /** 칸 바탕 (가운데 기준 둥근 사각형). wrong이면 빨간 테두리 */
      private fill(t: Tile, wrong: boolean) {
        const s = this.tileSize;
        const r = Math.min(22, s * 0.14);
        t.bg
          .clear()
          .fillStyle(t.color, 1)
          .fillRoundedRect(-s / 2, -s / 2, s, s, r);
        if (wrong) {
          t.bg
            .lineStyle(8, COLORS.wrong, 1)
            .strokeRoundedRect(-s / 2 + 4, -s / 2 + 4, s - 8, s - 8, r);
        }
      }

      /** 돌던 모션을 그 자리에서 끝낸다. 연타해도 입력이 씹히지 않게 하는 지점이다 */
      private settle(t: Tile) {
        this.tweens.killTweensOf(t.box);
        t.box.setX(t.x);
        this.fill(t, false);
      }

      private shake(i: number) {
        const t = this.tiles[i];
        if (!t) return;
        this.settle(t);
        this.fill(t, true);
        this.tweens.add({
          targets: t.box,
          x: { from: t.x - SHAKE_PX, to: t.x + SHAKE_PX },
          duration: SHAKE_MS / 4,
          yoyo: true,
          repeat: 1,
          onComplete: () => this.settle(t),
        });
        const at = this.grid.getLocalTransformMatrix().transformPoint(t.x, t.box.y);
        const text = this.add
          .text(
            at.x,
            at.y - this.tileSize / 2,
            ctx.t("penalty", { sec: this.cfg.penaltyMs / 1000 }),
            {
              fontFamily: "sans-serif",
              fontSize: "44px",
              fontStyle: "bold",
              color: TEXT.wrong,
            },
          )
          .setOrigin(0.5);
        this.tweens.add({
          targets: text,
          y: text.y - FLOAT_PX,
          alpha: 0,
          duration: FLOAT_MS,
          ease: "Quad.easeOut",
          onComplete: () => text.destroy(),
        });
      }

      /** 다 풀었다: 칸을 치우고 "다 풀었어요"와 감점 횟수 (기록은 라운드 결과에서) */
      private showDone() {
        this.grid.removeAll(true);
        this.tiles = [];
        const cy = GRID.top + GRID.size / 2;
        const title = this.add
          .text(W / 2, cy - 40, ctx.t("done"), {
            fontFamily: "sans-serif",
            fontSize: "88px",
            fontStyle: "bold",
            color: TEXT.ink,
          })
          .setOrigin(0.5);
        this.add
          .text(W / 2, cy + 60, ctx.t("wrongCount", { n: this.play.wrong }), {
            fontFamily: "sans-serif",
            fontSize: "40px",
            color: TEXT.dim,
          })
          .setOrigin(0.5);
        title.setScale(POP_FROM);
        this.tweens.add({ targets: title, scale: 1, duration: POP_MS, ease: "Quad.easeOut" });
      }
    },
};

/** 칸 i의 색 (다른 칸만 밝기가 delta만큼 다르다) */
function colorOf(level: OddTileLevel, i: number): number {
  const light = i === level.odd ? level.light + level.delta : level.light;
  return Phaser.Display.Color.HSLToColor(level.hue / 360, level.sat / 100, light / 100).color;
}
