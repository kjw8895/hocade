// 10초세기 씬 (M5-11). 캔버스 안에는 스톱워치와 안내만 그린다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10).
//
// 기록은 **브라우저가 잰 값**이다 (docs/GAMES.md "시간 재기"). 화면에 그려진 숫자가 아니라
// 멈춤을 누른 순간의 이벤트 시각(input.action1At)으로 계산하므로 화면 갱신 주기의 영향을 받지 않는다.
// 기준은 ctx.startedAt(플레이 시작을 이 브라우저 시계로 바꾼 값)이라 씬이 늦게 떠도 모두 같은 순간부터 잰다.
//
// 기회는 한 번이다. 0번 답 하나만 보내고 그 뒤 입력은 무시한다.
// 다른 사람의 기록은 라운드 결과에서 본다 (순위표의 record).
import type { GameScene, GameSceneContext } from "@hocade/shared";
import { SCENE_UI } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { rules } from "./rules";

/** 세로 기준 디자인 해상도. GameCanvas가 Scale.FIT으로 기기 크기에 맞춘다 */
const W = 720;
const H = 1280;

/** 스톱워치 몸체 (가운데 원) */
const WATCH = { x: W / 2, y: 600, r: 250 };
/** 위쪽 꼭지 (누르는 단추 모양) */
const CROWN = { w: 92, h: 56 };

/** 멈췄을 때 숫자가 톡 커졌다 돌아오는 시간 */
const POP_MS = 160;

const durationMs = manifest.durationSec * 1000;

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색"). 편 가르기와 같은 톤 */
  bg: SCENE_UI.bg[manifest.stage],
  /** 몸체 테두리·꼭지는 앱 UI와 같은 어두운 톤 (SPEC Q50) */
  rim: SCENE_UI.button.panel,
  face: 0xfbf8f0,
  /** 1초마다 한 칸씩 도는 눈금 */
  tick: 0xc9c1ad,
  tickOn: 0xc79a2a,
  /** 가린 숫자 위 덮개 */
  cover: 0x535e7c,
};

const TEXT = {
  digits: "#1f2433",
  stopped: "#b5831a",
  hidden: "#ffffff",
  dim: "#5b6272",
};

/** ms → "9.77" (1/100초 반올림, rules.ts와 같은 반올림) */
function format(ms: number): string {
  return (Math.round(ms / 10) / 100).toFixed(2);
}

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TenSecondsScene extends Phaser.Scene {
      private cfg = rules.config(ctx.difficulty);
      /** 플레이 시작 (performance.now 기준). 없으면 씬이 만들어진 순간 */
      private start = ctx.startedAt ?? performance.now();
      /** 멈춘 기록(ms, 보낸 값). null이면 아직 */
      private stopped: number | null = null;
      private hidden = false;
      private digits!: Phaser.GameObjects.Text;
      private cover!: Phaser.GameObjects.Graphics;
      private coverText!: Phaser.GameObjects.Text;
      private ticks!: Phaser.GameObjects.Graphics;
      private hint!: Phaser.GameObjects.Text;
      /** 마지막으로 그린 초 (바뀔 때만 다시 그린다) */
      private ticksDrawn = -1;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.buildWatch();

        this.add
          .text(W / 2, 180, ctx.t("target", { seconds: format(this.cfg.targetMs) }), {
            fontFamily: "sans-serif",
            fontSize: "52px",
            fontStyle: "bold",
            color: TEXT.digits,
          })
          .setOrigin(0.5);

        this.digits = this.add
          .text(WATCH.x, WATCH.y, "0.00", {
            fontFamily: "sans-serif",
            fontSize: "150px",
            fontStyle: "bold",
            color: TEXT.digits,
          })
          .setOrigin(0.5)
          .setDepth(2);

        // 어려움: 숫자를 덮는 판. 그 아래에서도 시계는 계속 흐른다
        this.cover = this.add.graphics().setDepth(3).setVisible(false);
        this.cover.fillStyle(COLORS.cover, 1);
        this.cover.fillRoundedRect(WATCH.x - 190, WATCH.y - 95, 380, 190, 40);
        this.coverText = this.add
          .text(WATCH.x, WATCH.y, "?", {
            fontFamily: "sans-serif",
            fontSize: "120px",
            fontStyle: "bold",
            color: TEXT.hidden,
          })
          .setOrigin(0.5)
          .setDepth(4)
          .setVisible(false);

        this.hint = this.add
          .text(W / 2, H - 270, ctx.t(ctx.hud?.touch ? "stopTouch" : "stopKey"), {
            fontFamily: "sans-serif",
            fontSize: "44px",
            color: TEXT.dim,
          })
          .setOrigin(0.5);
        this.add
          .text(W / 2, H - 200, ctx.t("oneTry"), {
            fontFamily: "sans-serif",
            fontSize: "36px",
            color: TEXT.dim,
          })
          .setOrigin(0.5);
      }

      override update() {
        const input = ctx.input.read();
        if (this.stopped !== null) return;

        const now = performance.now();
        const elapsed = Math.min(durationMs, Math.max(0, now - this.start));
        if (input.action1At !== undefined) {
          this.stop(input.action1At - this.start);
          return;
        }

        this.digits.setText(format(elapsed));
        this.drawTicks(elapsed);
        if (!this.hidden && this.cfg.hideAfterMs !== null && elapsed >= this.cfg.hideAfterMs) {
          this.hide(true);
        }
      }

      /**
       * 멈춤. 누른 순간 기준의 기록을 한 번만 보낸다 (0번 답, SPEC Q46).
       * 제한시간이 지난 뒤나 시작 전 입력은 받지 않는다 (서버도 endsAt 뒤 답은 버린다)
       */
      private stop(ms: number) {
        if (ms < 0 || ms > durationMs) return;
        const record = Math.round(ms);
        this.stopped = record;
        ctx.net.send({ q: 0, a: record });
        ctx.events.emit("stopped", { record });

        // 어려움도 멈추면 숫자를 보여 준다
        this.hide(false);
        this.digits.setText(format(record)).setColor(TEXT.stopped);
        this.drawTicks(record);
        this.tweens.add({
          targets: this.digits,
          scale: { from: 1.18, to: 1 },
          duration: POP_MS,
          ease: "Back.easeOut",
        });
        this.hint.setText(ctx.t("stopped"));
      }

      private hide(on: boolean) {
        this.hidden = on;
        this.cover.setVisible(on);
        this.coverText.setVisible(on);
        this.digits.setVisible(!on);
        this.ticks.setVisible(!on);
        if (on) ctx.events.emit("hidden");
      }

      // ── 그리기 ──────────────────────────────────────────

      private buildWatch() {
        const g = this.add.graphics();
        // 꼭지
        g.fillStyle(COLORS.rim, 1);
        g.fillRoundedRect(
          WATCH.x - CROWN.w / 2,
          WATCH.y - WATCH.r - CROWN.h,
          CROWN.w,
          CROWN.h + 20,
          14,
        );
        // 몸체
        g.fillCircle(WATCH.x, WATCH.y, WATCH.r + 22);
        g.fillStyle(COLORS.face, 1);
        g.fillCircle(WATCH.x, WATCH.y, WATCH.r);
        this.ticks = this.add.graphics().setDepth(1);
        this.drawTicks(0);
      }

      /** 10칸 눈금: 지난 초만큼 칠한다 (10초를 넘으면 다시 처음부터). 어려움에서 숫자를 가리면 함께 가린다 */
      private drawTicks(ms: number) {
        const sec = Math.floor(ms / 1000);
        if (sec === this.ticksDrawn) return;
        this.ticksDrawn = sec;
        const on = sec % 10;
        const g = this.ticks.clear();
        for (let i = 0; i < 10; i++) {
          const angle = -Math.PI / 2 + (i / 10) * Math.PI * 2;
          const x = WATCH.x + Math.cos(angle) * (WATCH.r - 34);
          const y = WATCH.y + Math.sin(angle) * (WATCH.r - 34);
          g.fillStyle(i < on ? COLORS.tickOn : COLORS.tick, 1);
          g.fillCircle(x, y, 14);
        }
      }
    },
};
