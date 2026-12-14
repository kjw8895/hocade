// 캐릭터 밑 닉네임 이름표 공용 UI (SPEC M5-107, Q141). 미로탈출·인내의 계단·폭탄 돌리기가 쓴다.
// 게임이 아니라 공용 씬 UI라 게임 폴더끼리 import하지 않는 규칙의 예외다 — 각 게임 scene.ts만 import한다
// (Phaser를 쓰므로 rules.ts·manifest.ts에서는 쓰지 않는다, ARCHITECTURE ADR-19).
//
// 씬은 캐릭터를 그릴 때마다 place(id, x, 발 y, 캐릭터 depth, 캐릭터 키)를 부르고, 프레임 끝에 endFrame()을 부른다.
// 글자 크기는 캐릭터 키(그림 프레임 높이, px)의 0.24배를 13~18px로 자른다: 미로탈출처럼 캐릭터가 작으면 이름표도 작게,
// 다만 폰에서 읽히도록 13px 아래로는 내리지 않는다 (2026-12-14 사용자 결정, Q141).
// 이번 프레임에 place하지 않은 이름표는 숨긴다(몸이 사라진 사람). Text는 사람마다 처음 한 번만 만든다.
// 겹치면 내 이름이 맨 위에 진하게, 다른 사람 이름은 그 캐릭터 바로 위 depth에 조금 흐리게 (2026-12-14 사용자 결정).
// 긴 이름은 6자 + "…" (shortNickname)
import type { PlayerId } from "@hocade/shared";
import { shortNickname } from "@hocade/shared";
import Phaser from "phaser";

const FONT = "sans-serif";
/** 글자 크기 = 캐릭터 키 × ratio를 min~max px로 자른다 (세로 720×1280 기준 캔버스) */
const SIZE = { ratio: 0.24, min: 13, max: 18 } as const;
const INK = "#1f2433";
const RIM = "#ffffff";
/** 다른 사람 이름 불투명도 */
const OTHER_ALPHA = 0.75;
/** 내 이름 depth: 다른 사람 캐릭터·이름표보다 위 */
const ME_DEPTH = 900;
/** 발과 이름 사이 (px) */
const GAP = 2;

export interface NameTags {
  /**
   * 이번 프레임에 이 사람의 이름표를 발 밑(x, feetY)에 둔다. depth는 그 캐릭터 sprite의 depth,
   * figureH는 캐릭터 그림 프레임의 화면 높이(px)로 글자 크기를 정한다
   */
  place(id: PlayerId, x: number, feetY: number, depth: number, figureH: number): void;
  /** 이번 프레임에 place하지 않은 이름표를 숨긴다 */
  endFrame(): void;
}

export function createNameTags(
  scene: Phaser.Scene,
  players: readonly { id: PlayerId; nickname: string }[],
  me: PlayerId,
): NameTags {
  const names = new Map(players.map((p) => [p.id, shortNickname(p.nickname)]));
  const tags = new Map<PlayerId, Phaser.GameObjects.Text>();
  const placed = new Set<PlayerId>();
  /** 이름표마다 지금 글자 크기. 바뀔 때만 글꼴을 다시 설정한다 (Text를 다시 그리므로) */
  const sizes = new Map<PlayerId, number>();

  const tagOf = (id: PlayerId): Phaser.GameObjects.Text | undefined => {
    const existing = tags.get(id);
    if (existing) return existing;
    const name = names.get(id);
    if (name === undefined) return undefined;
    const tag = scene.add
      .text(0, 0, name, {
        fontFamily: FONT,
        fontStyle: "bold",
        color: INK,
        align: "center",
      })
      .setOrigin(0.5, 0)
      .setAlpha(id === me ? 1 : OTHER_ALPHA);
    tags.set(id, tag);
    return tag;
  };

  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    for (const tag of tags.values()) tag.destroy();
    tags.clear();
  });

  return {
    place(id, x, feetY, depth, figureH) {
      const tag = tagOf(id);
      if (!tag) return;
      placed.add(id);
      const size = fontSize(figureH);
      if (sizes.get(id) !== size) {
        sizes.set(id, size);
        tag.setFontSize(size).setStroke(RIM, Math.max(3, Math.round(size * 0.22)));
      }
      tag
        .setVisible(true)
        .setPosition(x, feetY + GAP)
        .setDepth(id === me ? ME_DEPTH : depth + 0.001);
    },
    endFrame() {
      for (const [id, tag] of tags) {
        if (!placed.has(id)) tag.setVisible(false);
      }
      placed.clear();
    },
  };
}

/** 캐릭터 키(px)에 맞춘 글자 크기 (px, 정수) */
export function fontSize(figureH: number): number {
  const raw = Number.isFinite(figureH) ? Math.round(figureH * SIZE.ratio) : SIZE.max;
  return Math.max(SIZE.min, Math.min(SIZE.max, raw));
}
