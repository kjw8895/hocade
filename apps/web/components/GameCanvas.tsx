"use client";

import type Phaser from "phaser";
import { useEffect, useRef } from "react";

export interface GameCanvasProps {
  /** Phaser 모듈을 받아 씬 목록을 만든다 (Phaser는 브라우저에서만 불러온다) */
  scenes: (phaser: typeof Phaser) => Phaser.Types.Scenes.SceneType[];
  width: number;
  height: number;
  className?: string;
}

let active = 0;
/** 살아 있는 Phaser 인스턴스 수 (메모리 해제 확인용, 데모·테스트에서 읽는다) */
export const activeGameCount = () => active;

/**
 * Phaser 인스턴스 생성·파괴 (ARCHITECTURE §11.2). 마운트 시 만들고 언마운트 시 destroy(true)로
 * 캔버스까지 지운다. scenes는 마운트 시점 값만 쓴다 (바꾸려면 key를 바꿔 다시 마운트).
 */
export function GameCanvas({ scenes, width, height, className }: GameCanvasProps) {
  const parent = useRef<HTMLDivElement>(null);
  const scenesRef = useRef(scenes);

  useEffect(() => {
    let game: Phaser.Game | undefined;
    let cancelled = false;

    // 정적 내보내기 중 서버 렌더링에서 Phaser(window 사용)가 실행되지 않도록 동적 import
    void import("phaser").then((mod) => {
      const P = (mod.default ?? mod) as typeof Phaser;
      if (cancelled || !parent.current) return;
      game = new P.Game({
        type: P.AUTO,
        parent: parent.current,
        width,
        height,
        transparent: true,
        scale: { mode: P.Scale.FIT, autoCenter: P.Scale.CENTER_BOTH },
        // 기본 터치 포인터는 1개라, 한 손가락이 닿아 있는 동안 다른 손가락 터치를 버린다.
        // 씬이 그리는 버튼(방향·숫자패드)을 양손으로 번갈아 누를 수 있게 늘린다 (M5-19)
        input: { activePointers: 3 },
        scene: scenesRef.current(P),
      });
      active++;
      game.events.once(P.Core.Events.DESTROY, () => {
        active--;
      });
    });

    return () => {
      cancelled = true;
      game?.destroy(true);
    };
  }, [width, height]);

  return <div ref={parent} className={className} data-testid="game-canvas" />;
}
