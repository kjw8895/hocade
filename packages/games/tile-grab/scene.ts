// 땅따먹기 씬 (SPEC M5-86, 화면 시안 B안). 위에 내 색 동그라미, 그 아래 네모 판만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10). 플레이 중에는 칸 수·순위를 보여 주지 않는다.
//
// 판은 서버가 보내 주지 않는다. 같은 시드·경기 시작 인원으로 같은 판을 만드는 쪽이 클라이언트다 (ARCHITECTURE §5.2b).
// 칸 주인은 공유 판에 있고, ctx.net.onSnapshot이 그릴 판을 준다 (§7.2, ADR-48):
//   멀티는 서버 판 + 아직 서버가 반영하지 않은 내 수(boardNet), 혼자는 로컬 루프의 판.
// 누르면 { q, a: { cell } }를 보내고, net이 그 자리에서 내 수를 겹친 판을 다시 주므로 바로 내 색이 된다.
// 그리기는 주인이 바뀐 칸만 다시 그린다 (12명이 연타해도 칸 64개 중 바뀐 것만).
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { PLAYER_COLORS, SCENE_UI, STICKER, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { EMPTY, rules, type TileGrabShared } from "./rules";

/**
 * 디자인 해상도 720×960 (manifest.stageAspect "3:4", ADR-49). GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다.
 * 9:16보다 세로가 짧아 폰에서 너비에 맞춰 그려지고, 판이 화면 너비를 거의 다 쓴다
 */
const W = 720;

/** 내 색 동그라미 (위쪽) */
const ME = { y: 90, r: 34 };
/** 판: 정사각형 영역에 칸을 깐다. 아래에 86px 남는다 */
const GRID = { size: 704, top: 170 };
/** 칸 간격·모서리 */
const GAP = 6;
const RADIUS = 12;
/** 내 칸 흰 테두리 두께 */
const RIM = 6;
/** 누른 칸이 톡 커졌다 돌아온다 (입력은 막지 않는다) */
const POP_MS = 120;
const POP_TO = 1.08;

/** "#rrggbb" → 0xrrggbb */
const hex = (c: string) => Number.parseInt(c.slice(1), 16);

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg[manifest.stage],
  /** 빈 칸: 무대보다 한 단계 밝은 크림 */
  empty: SCENE_UI.overlay.light.pad,
  emptyEdge: SCENE_UI.overlay.light.well,
  /** 흰 스티커 테두리 (STICKER.rim) */
  rim: hex(STICKER.rim),
  /** 먹색 외곽선 (STICKER.outline) */
  outline: hex(STICKER.outline),
};

const TEXT = { ink: "#1f2433" };

/** 자리 번호 → 칸 색. 범위 밖이면 회색 */
const fillOf = (index: number) =>
  hex((PLAYER_COLORS[index] ?? PLAYER_COLORS[PLAYER_COLORS.length - 1]!).fill);

interface Cell {
  box: Phaser.GameObjects.Container;
  g: Phaser.GameObjects.Graphics;
  /** 지금 그려진 주인 (처음엔 그린 적 없음) */
  owner: number | null;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TileGrabScene extends Phaser.Scene {
      private cfg = rules.config();
      private board = rules.board(
        createRng(ctx.seed),
        this.cfg,
        ctx.playerCount ?? Math.max(1, ctx.players.length),
      );
      private myIndex = ctx.players.find((p) => p.id === ctx.me)?.index ?? 0;
      /** 플레이 시작 (performance.now 기준). 마감 뒤 누른 것은 보내지 않는다 */
      private start = ctx.startedAt ?? performance.now();
      // 오늘의 도전은 manifest와 다른 제한시간을 넘긴다 (GameSceneContext.durationSec)
      private durationMs = (ctx.durationSec ?? manifest.durationSec) * 1000;
      /** 보낸 수의 순번 */
      private q = 0;
      private cells: Cell[] = [];
      private cellSize = 0;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.buildMe();
        this.buildGrid();
        this.paint(rules.shared(this.board));
        this.unsubscribe = ctx.net.onSnapshot((snap) => {
          const s = snap as TileGrabShared | null;
          if (s && Array.isArray(s.cells) && s.cells.length === this.cells.length) this.paint(s);
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
      }

      /** 위쪽: 내 색 동그라미와 "내 색" */
      private buildMe() {
        const g = this.add.graphics();
        const label = this.add
          .text(0, ME.y, ctx.t("myColor"), {
            fontFamily: "sans-serif",
            fontSize: "40px",
            fontStyle: "bold",
            color: TEXT.ink,
          })
          .setOrigin(0, 0.5);
        const gap = 18;
        const total = ME.r * 2 + gap + label.width;
        const cx = (W - total) / 2 + ME.r;
        label.setX(cx + ME.r + gap);
        g.fillStyle(fillOf(this.myIndex), 1)
          .fillCircle(cx, ME.y, ME.r)
          .lineStyle(RIM, COLORS.rim, 1)
          .strokeCircle(cx, ME.y, ME.r);
      }

      private buildGrid() {
        const n = this.board.size;
        this.cellSize = (GRID.size - GAP * (n - 1)) / n;
        const left = (W - GRID.size) / 2;
        for (let i = 0; i < n * n; i++) {
          const x = left + (i % n) * (this.cellSize + GAP) + this.cellSize / 2;
          const y = GRID.top + Math.floor(i / n) * (this.cellSize + GAP) + this.cellSize / 2;
          const g = this.add.graphics();
          const box = this.add.container(x, y, [g]);
          this.cells.push({ box, g, owner: null });
        }
        // 칸마다 zone을 두지 않고 판 하나로 받아 위치로 칸을 고른다 (간격을 눌러도 가까운 칸)
        this.add
          .zone(left, GRID.top, GRID.size, GRID.size)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true })
          .on("pointerdown", (p: Phaser.Input.Pointer) => this.tap(p.x - left, p.y - GRID.top));
      }

      private tap(px: number, py: number) {
        if (performance.now() - this.start >= this.durationMs) return;
        const n = this.board.size;
        const step = GRID.size / n;
        const col = Math.min(n - 1, Math.max(0, Math.floor(px / step)));
        const row = Math.min(n - 1, Math.max(0, Math.floor(py / step)));
        const cell = row * n + col;
        if (this.cells[cell]!.owner === this.myIndex) return; // 이미 내 칸: 보내지 않는다
        ctx.net.send({ q: this.q, a: { cell } });
        this.q += 1;
        this.pop(cell);
      }

      /** 주인이 바뀐 칸만 다시 그린다 */
      private paint(s: TileGrabShared) {
        s.cells.forEach((owner, i) => {
          const c = this.cells[i]!;
          if (c.owner === owner) return;
          c.owner = owner;
          this.drawCell(c);
        });
      }

      private drawCell(c: Cell) {
        const h = this.cellSize / 2;
        const g = c.g.clear();
        if (c.owner === null || c.owner === EMPTY) {
          g.fillStyle(COLORS.empty, 1)
            .fillRoundedRect(-h, -h, this.cellSize, this.cellSize, RADIUS)
            .lineStyle(3, COLORS.emptyEdge, 1)
            .strokeRoundedRect(-h, -h, this.cellSize, this.cellSize, RADIUS);
          return;
        }
        g.fillStyle(fillOf(c.owner), 1).fillRoundedRect(
          -h,
          -h,
          this.cellSize,
          this.cellSize,
          RADIUS,
        );
        if (c.owner === this.myIndex) {
          // 내 칸: 흰 테두리 안쪽에 얇은 외곽선을 둘러 밝은 색(노랑·라임)에서도 보이게
          const r = h - RIM / 2;
          g.lineStyle(RIM, COLORS.rim, 1)
            .strokeRoundedRect(-r, -r, r * 2, r * 2, RADIUS - RIM / 2)
            .lineStyle(2, COLORS.outline, 0.35)
            .strokeRoundedRect(-h, -h, this.cellSize, this.cellSize, RADIUS);
        }
      }

      private pop(cell: number) {
        const box = this.cells[cell]!.box;
        this.tweens.killTweensOf(box);
        box.setScale(1);
        this.tweens.add({ targets: box, scale: POP_TO, duration: POP_MS / 2, yoyo: true });
      }
    },
};
