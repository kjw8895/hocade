// 편 가르기 씬 (M5-3). 캔버스 안에는 편 본보기·줄·방향 버튼만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 서버는 문제를 보내 주지 않는다. 같은 시드로 같은 문제를 만드는 쪽이 클라이언트다 (ARCHITECTURE §7):
// createRng(ctx.seed)를 0번부터 차례로 이어 써야 서버 채점과 어긋나지 않는다.
//
// 편 번호(0 왼쪽, 1 오른쪽, 2 아래)는 rules.ts가 정하고, **어느 색·포즈의 편이 어느 방향에 서는지**는
// 화면에만 걸린 문제라 여기서 라운드 시드로 정한다 (모두에게 같고 라운드 동안 바뀌지 않는다).
import type { Dir, GameScene, GameSceneContext } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import Phaser from "phaser";
import { FIGURE_ORIGIN, TEAM_STYLES, teamFrame } from "./art";
import atlasJson from "./assets/atlas.json";
import { manifest } from "./manifest";
import { type LeftRightPuzzle, rules } from "./rules";

const ATLAS = "left-right";
const atlasUrl = new URL("./assets/atlas.svg", import.meta.url).href;

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 편 번호 → 방향. 0 왼쪽, 1 오른쪽, 2 아래 (rules.ts와 같은 약속) */
const TEAM_DIRS = ["left", "right", "down"] as const;
const DIR_LABEL: Record<(typeof TEAM_DIRS)[number], string> = {
  left: "←",
  right: "→",
  down: "↓",
};

/** 편 본보기가 서는 자리 (발 위치) */
const SAMPLE_POS = [
  { x: 96, y: 560 },
  { x: W - 96, y: 560 },
  { x: W / 2, y: 1000 },
];

/** 줄: 맨 앞은 아래쪽에 크게, 뒤 캐릭터는 위로 작게 쌓인다 */
const QUEUE_SHOWN = 6;
const QUEUE_FRONT = { x: W / 2, y: 780 };
const QUEUE_GAP = 104;
const FRONT_SCALE = 1;
const BEHIND_SCALE = 0.72;
const SAMPLE_SCALE = 0.9;

/** 방향 버튼 (터치). number·direction은 터치 UI가 자동 배치되지 않는다 (ARCHITECTURE §11.3) */
const BTN = { w: 184, h: 112, y: H - 190 };
const BTN_X = [150, W - 150, W / 2];

/** 키보드로 눌렀을 때 버튼이 눌린 것처럼 보이는 시간 */
const FLASH_MS = 90;

const COLORS = {
  bg: 0x2f3647,
  panel: 0x3f4860,
  panelDown: 0x535e7c,
  /** 맨 앞 캐릭터 발밑 강조 */
  spot: 0xe8b030,
};

const TEXT = {
  normal: "#ffffff",
  dim: "#7f8aa3",
};

interface DirButton {
  team: number;
  box: Phaser.GameObjects.Graphics;
  text: Phaser.GameObjects.Text;
  x: number;
  flashUntil: number;
  down: boolean;
  drawn: string;
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class LeftRightScene extends Phaser.Scene {
      private rng = createRng(ctx.seed);
      private cfg = rules.config(ctx.difficulty);
      private puzzles: LeftRightPuzzle[] = [];
      /** 지금 보고 있는 문제 번호 = 지금까지 낸 답 수 */
      private q = 0;
      /**
       * 편 번호 → 아트 스타일 번호. 같은 시드면 모두 같다.
       * 문제 생성용 rng와 섞이면 서버 채점과 어긋나므로 반드시 다른 Rng를 쓴다
       */
      private styles: number[] = [];
      private queue: Phaser.GameObjects.Image[] = [];
      private queueShadows: Phaser.GameObjects.Image[] = [];
      private spot!: Phaser.GameObjects.Graphics;
      private buttons: DirButton[] = [];

      constructor() {
        super(manifest.id);
      }

      preload() {
        // 아틀라스 JSON은 번들에 들어 있으므로 객체로 넘긴다
        this.load.atlas(ATLAS, atlasUrl, atlasJson);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.styles = createRng(ctx.seed ^ 0x9e3779b9)
          .shuffle(TEAM_STYLES.map((_, i) => i))
          .slice(0, this.cfg.teams);

        this.spot = this.add.graphics().setDepth(-1);
        this.spot.fillStyle(COLORS.spot, 0.22);
        this.spot.fillEllipse(QUEUE_FRONT.x, QUEUE_FRONT.y, 190, 54);

        this.buildSamples();
        this.buildQueue();
        this.buildButtons();
        this.showQueue();
      }

      // ── 문제 ────────────────────────────────────────────

      /** q번 문제. 서버 puzzleAt과 같이 rng를 0번부터 이어 쓰며 필요한 번호까지 늘린다 */
      private puzzleAt(q: number): LeftRightPuzzle {
        while (this.puzzles.length <= q) this.puzzles.push(rules.generate(this.rng, this.cfg));
        return this.puzzles[q]!;
      }

      private frameOf(team: number): string {
        return teamFrame(this.styles[team] ?? 0);
      }

      private showQueue() {
        this.queue.forEach((img, i) => img.setFrame(this.frameOf(this.puzzleAt(this.q + i).team)));
      }

      // ── 입력 ────────────────────────────────────────────

      /**
       * 한 명 보내기. 서버는 q가 지금까지 낸 답 수와 같을 때만 받으므로 (SPEC Q46)
       * 문제당 한 번만 보내고 맞든 틀리든 바로 다음으로 넘어간다. 정답 여부는 보여 주지 않는다
       */
      private answer(team: number) {
        ctx.net.send({ q: this.q, a: team });
        this.q += 1;
        this.showQueue();
      }

      override update() {
        // 누른 순서 그대로 처리한다. 한 프레임에 두 번 들어와도 두 명이 빠진다
        for (const dir of ctx.input.read().dirs ?? []) {
          const team = this.teamOf(dir);
          if (team === null) continue;
          this.flash(team);
          this.answer(team);
        }
        this.drawButtons();
      }

      /** 이번 난이도에서 쓰지 않는 방향(보통의 ↓, 모든 난이도의 ↑)은 아무 일도 하지 않는다 */
      private teamOf(dir: Dir): number | null {
        const team = TEAM_DIRS.indexOf(dir as (typeof TEAM_DIRS)[number]);
        return team >= 0 && team < this.cfg.teams ? team : null;
      }

      private flash(team: number) {
        const button = this.buttons.find((b) => b.team === team);
        if (button) button.flashUntil = this.time.now + FLASH_MS;
      }

      // ── 그리기 ──────────────────────────────────────────

      private buildSamples() {
        for (let team = 0; team < this.cfg.teams; team++) {
          const pos = SAMPLE_POS[team]!;
          this.add.image(pos.x, pos.y, ATLAS, "shadow").setScale(SAMPLE_SCALE);
          this.add
            .image(pos.x, pos.y, ATLAS, this.frameOf(team))
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
            .setScale(SAMPLE_SCALE);
          this.add
            .text(pos.x, pos.y + 34, DIR_LABEL[TEAM_DIRS[team]!], {
              fontFamily: "sans-serif",
              fontSize: "56px",
              fontStyle: "bold",
              color: TEXT.normal,
            })
            .setOrigin(0.5);
        }
      }

      private buildQueue() {
        // 뒤 캐릭터가 앞 캐릭터에 가리도록 뒤에서부터 만든다
        for (let i = QUEUE_SHOWN - 1; i >= 0; i--) {
          const y = QUEUE_FRONT.y - i * QUEUE_GAP;
          const scale = i === 0 ? FRONT_SCALE : BEHIND_SCALE;
          this.queueShadows[i] = this.add
            .image(QUEUE_FRONT.x, y, ATLAS, "shadow")
            .setScale(scale)
            .setAlpha(i === 0 ? 1 : 0.6);
          this.queue[i] = this.add
            .image(QUEUE_FRONT.x, y, ATLAS, teamFrame(0))
            .setOrigin(FIGURE_ORIGIN.x, FIGURE_ORIGIN.y)
            .setScale(scale)
            .setAlpha(i === 0 ? 1 : 0.75);
        }
      }

      private buildButtons() {
        for (let team = 0; team < this.cfg.teams; team++) {
          const x = BTN_X[team]!;
          const box = this.add.graphics();
          const text = this.add
            .text(x, BTN.y + BTN.h / 2, DIR_LABEL[TEAM_DIRS[team]!], {
              fontFamily: "sans-serif",
              fontSize: "64px",
              fontStyle: "bold",
              color: TEXT.normal,
            })
            .setOrigin(0.5);
          const button: DirButton = {
            team,
            box,
            text,
            x,
            flashUntil: 0,
            down: false,
            drawn: "",
          };
          this.buttons.push(button);

          const zone = this.add
            .zone(x - BTN.w / 2, BTN.y, BTN.w, BTN.h)
            .setOrigin(0, 0)
            .setInteractive({ useHandCursor: true });
          zone.on("pointerdown", () => {
            button.down = true;
            this.answer(team);
          });
          zone.on("pointerup", () => (button.down = false));
          zone.on("pointerout", () => (button.down = false));
        }
        this.drawButtons();
      }

      /** 바뀐 버튼만 다시 그린다 */
      private drawButtons() {
        for (const button of this.buttons) {
          const pressed = button.down || this.time.now < button.flashUntil;
          const state = pressed ? "down" : "up";
          if (button.drawn === state) continue;
          button.drawn = state;
          button.box.clear();
          button.box.fillStyle(pressed ? COLORS.panelDown : COLORS.panel, 1);
          button.box.fillRoundedRect(button.x - BTN.w / 2, BTN.y, BTN.w, BTN.h, 20);
          button.text.setColor(pressed ? TEXT.normal : TEXT.dim);
        }
      }
    },
};
