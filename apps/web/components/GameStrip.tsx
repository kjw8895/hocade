import Image from "next/image";
import { GAME_THUMB_SIZE, gameThumbSrc, publicGameIds } from "../lib/gameInfo";
import type { Locale } from "../lib/i18n/locale";

/** 먼저 보여 줄 게임. 비슷한 화면(숫자패드 등)이 붙지 않게 고른 순서이고, 여기 없는 게임은 등록 순서로 뒤에 붙는다 */
const FIRST = [
  "patience-stairs",
  "ten-seconds",
  "maze",
  "left-right",
  "cube-count",
  "flags",
  "block-roll",
  "rock-paper-scissors",
  "number-order",
  "unique-pick",
  "odd-tile",
  "gugudan",
  "color-trap",
];

/** 게임 하나가 지나가는 데 걸리는 시간. 게임이 늘어도 흐르는 빠르기는 같다 */
const SEC_PER_GAME = 6;

/**
 * 홈 첫 화면에서 옆으로 흐르는 게임 그림 (SPEC M10-40). 무엇을 하는 곳인지 보여 주는 장식이라 누를 수 없고
 * 스크린리더도 읽지 않는다. 게임 이름과 소개 링크는 아래 게임 목록에 있다.
 * 같은 목록을 두 번 이어 붙이고 절반만큼 움직여 끊김 없이 돈다 (움직임은 globals.css `.game-strip`)
 */
export function GameStrip({ lang }: { lang: Locale }) {
  const ids = publicGameIds();
  const order = [
    ...FIRST.filter((id) => ids.includes(id)),
    ...ids.filter((id) => !FIRST.includes(id)),
  ];
  return (
    <div className="game-strip overflow-hidden pt-1 pb-3" aria-hidden data-section="game-strip">
      <div
        className="game-strip-track flex w-max"
        style={{ animationDuration: `${order.length * SEC_PER_GAME}s` }}
      >
        {[...order, ...order].map((id, i) => (
          <Image
            key={i}
            // 흐르다 들어오는 그림이 늦게 뜨지 않게 미리 받되, 로고·스크립트보다는 뒤에 받는다
            loading="eager"
            fetchPriority="low"
            className="border-ink mr-3 aspect-[9/16] h-[clamp(8.125rem,36svh,21.25rem)] w-auto max-w-none shrink-0 rounded-2xl border-[3px] shadow-[0_6px_14px_rgba(0,0,0,0.4)] short:h-[clamp(8.125rem,52svh,12.5rem)]"
            src={gameThumbSrc(id, lang)}
            alt=""
            width={GAME_THUMB_SIZE.width}
            height={GAME_THUMB_SIZE.height}
          />
        ))}
      </div>
    </div>
  );
}
