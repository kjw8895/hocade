// template-lane 씬. 서버(또는 혼자 플레이 로컬 루프)가 보내는 LaneSnapshot을 그리고, 입력은 바뀔 때만 보낸다.
// 남은 시간·게임 설명·라운드 결과는 React가 그린다 (M3-6, M3-10). 프레임마다 바뀌는 값은 React state에 넣지 않는다.
//
// 나는 snapshot(예측, 서버와 어긋나지 않는다 — ADR-31)으로, 상대는 past(조금 과거의 서버 상태)로 그린다.
// 매 프레임 ctx.net.frame()을 불러 걸음을 진행하고, 돌려받은 LaneFrame의 비율로 걸음 사이를 보간해 그린다 —
// 걸음 타이머가 흔들려도 끊겨 보이지 않는다 (SPEC M5-52, ADR-35). frame이 없으면 onSnapshot으로 받은 상태를 그린다.
// 무대는 스냅샷에 없다: 라운드 시드로 서버와 같은 world를 만든다
import type {
  GameScene,
  GameSceneContext,
  LaneFrame,
  LaneSnapshot,
  StandardInput,
} from "@hocade/shared";
import { SCENE_UI, PLAYER_COLORS, createRng } from "@hocade/shared";
import Phaser from "phaser";
import { manifest } from "./manifest";
import { rules, type TemplateLaneBody } from "./rules";

const COLORS = {
  /** 밝은 바탕 (docs/ART.md "무대 색") */
  bg: SCENE_UI.bg.light,
  lane: 0xd8cfba,
  goal: SCENE_UI.button.panel,
  me: 0x1f2433,
};

/** 화면 폭의 이만큼을 무대 폭으로 쓴다 */
const STAGE_FILL = 0.85;
const BODY_RADIUS = 0.4;
/** 화면 아래에서 이만큼 위에 내 몸을 둔다 (카메라가 나를 따라간다) */
const ME_AT = 0.7;

export const scene: GameScene = {
  create: (ctx: GameSceneContext) =>
    class TemplateLaneScene extends Phaser.Scene {
      private world = rules.world(createRng(ctx.seed), rules.config(ctx.difficulty));
      private mine: TemplateLaneBody | null = null;
      private others = new Map<string, TemplateLaneBody>();
      private lastSent = "";
      private g!: Phaser.GameObjects.Graphics;
      private unsubscribe?: () => void;

      constructor() {
        super(manifest.id);
      }

      create() {
        this.cameras.main.setBackgroundColor(COLORS.bg);
        this.g = this.add.graphics();
        // 로컬 루프는 past가 없다 → snapshot이 곧 확인된 상태다
        this.unsubscribe = ctx.net.onSnapshot((snap, _confirmed, past) => {
          const now = snap as LaneSnapshot;
          const old = (past as LaneSnapshot | undefined) ?? now;
          const raw = now.bodies[ctx.me];
          this.mine = raw === undefined ? null : rules.decode(raw);
          this.others.clear();
          for (const [id, b] of Object.entries(old.bodies)) {
            if (id !== ctx.me) this.others.set(id, rules.decode(b));
          }
        });
        this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.unsubscribe?.());
        this.events.once(Phaser.Scenes.Events.DESTROY, () => this.unsubscribe?.());
      }

      override update() {
        this.sendInput(ctx.input.read());
        this.applyFrame(ctx.net.frame?.() as LaneFrame | undefined);
        const { width, height } = this.scale;
        const ppu = (width * STAGE_FILL) / this.world.width;
        const cx = width / 2;
        const camY = this.mine?.y ?? 0;
        const toY = (y: number) => height * ME_AT - (y - camY) * ppu;
        const g = this.g.clear();
        g.fillStyle(COLORS.lane, 1).fillRect(
          cx - (this.world.width / 2) * ppu,
          0,
          this.world.width * ppu,
          height,
        );
        g.lineStyle(6, COLORS.goal, 1).lineBetween(
          0,
          toY(this.world.goal),
          width,
          toY(this.world.goal),
        );
        // 상대 먼저, 나를 맨 위에 (불투명, 부딪히지 않으므로 겹쳐 보일 수 있다)
        for (const b of this.others.values()) this.drawBody(b, cx, toY, ppu, false);
        if (this.mine) this.drawBody(this.mine, cx, toY, ppu, true);
      }

      /** 걸음 사이를 보간한 몸으로 바꾼다 (frame이 없으면 onSnapshot으로 받은 그대로) */
      private applyFrame(f: LaneFrame | undefined) {
        const lerp = (a: unknown, b: unknown, k: number): TemplateLaneBody => {
          const from = rules.decode(a);
          const to = rules.decode(b);
          return { ...to, x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
        };
        if (f?.me) this.mine = lerp(f.me.prev, f.me.curr, f.me.alpha);
        if (f?.past) {
          this.others.clear();
          for (const [id, b] of Object.entries(f.past.to.bodies)) {
            if (id === ctx.me) continue;
            this.others.set(id, lerp(f.past.from.bodies[id] ?? b, b, f.past.alpha));
          }
        }
      }

      private drawBody(
        b: TemplateLaneBody,
        cx: number,
        toY: (y: number) => number,
        ppu: number,
        me: boolean,
      ) {
        const color = Phaser.Display.Color.HexStringToColor(
          PLAYER_COLORS[b.index % PLAYER_COLORS.length]!.fill,
        ).color;
        const x = cx + b.x * ppu;
        const y = toY(b.y);
        this.g.fillStyle(color, 1).fillCircle(x, y, BODY_RADIUS * ppu);
        if (me) this.g.lineStyle(4, COLORS.me, 1).strokeCircle(x, y, BODY_RADIUS * ppu);
      }

      /** 입력은 바뀌었을 때만 넷에 알린다. 서버로는 넷이 걸음마다 묶어 보낸다 (ARCHITECTURE §7.1) */
      private sendInput(input: StandardInput) {
        const key = JSON.stringify(input);
        if (key === this.lastSent) return;
        this.lastSent = key;
        ctx.net.send(input);
      }
    },
};
