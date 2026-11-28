"use client";

import { EMOJI_IDS, FEATURES, PLAYER_COLORS } from "@hocade/shared";
import { useTranslations } from "next-intl";
import { REACTION_GLYPH } from "../../lib/reactions";
import { useRoomStore } from "../../lib/room-store";
import type { AppMsg } from "../../lib/ws";

// 이모지 반응 (SPEC Q8·Q30). 정해진 8종만 보내고, 받은 반응은 화면 위쪽에 잠깐 띄운다.
// 보내기 바도 받은 반응도 위쪽에 두는 것은, 게임 중 아래쪽을 TouchControls가 차지하기 때문이다 (M3-11).
// FEATURES.reactions가 꺼져 있으면 둘 다 그리지 않는다 (M2-18). 호출부는 그대로 두어 다시 켜면 돌아온다

/**
 * 받은 반응 표시. 모든 페이즈에서 RoomSession이 그린다. 누르는 것을 막지 않게 pointer-events-none.
 * 보내기 바(경기 중에는 머리말 바로 아래)를 가리지 않도록 그 아래 높이에 띄운다 (M3-11)
 */
export function ReactionOverlay() {
  const t = useTranslations("reactions");
  const reactions = useRoomStore((s) => s.reactions);
  const players = useRoomStore((s) => s.view?.players);
  if (!FEATURES.reactions) return null;
  if (reactions.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-24 z-20 flex flex-wrap justify-center gap-2 px-4"
      aria-live="polite"
      data-reactions
    >
      {reactions.map((r) => {
        const player = players?.find((p) => p.id === r.from);
        const glyph = REACTION_GLYPH[r.e];
        return (
          <div
            key={r.key}
            className="bg-chalk text-ink border-ink flex items-center gap-1 rounded-full border-2 py-1 pr-3 pl-2"
            data-reaction={r.e}
            data-from={player?.nickname ?? ""}
          >
            <span className="text-2xl" role="img" aria-label={t(r.e)}>
              {glyph}
            </span>
            {player && (
              <span
                className="text-xs font-bold"
                style={{ color: PLAYER_COLORS[player.index]?.fill }}
              >
                {player.nickname}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 반응 보내기 버튼 8개. 횟수 제한은 서버가 한다 (넘는 것은 무시) */
export function ReactionBar({ send }: { send: (msg: AppMsg) => boolean }) {
  const t = useTranslations("reactions");
  if (!FEATURES.reactions) return null;
  return (
    <div className="flex justify-between gap-1" role="group" aria-label={t("bar")}>
      {EMOJI_IDS.map((e) => (
        <button
          key={e}
          type="button"
          className="bg-chalk border-ink flex size-10 items-center justify-center rounded-full border-2 text-2xl active:scale-90"
          aria-label={t(e)}
          onClick={() => send({ t: "react", e })}
        >
          {REACTION_GLYPH[e]}
        </button>
      ))}
    </div>
  );
}
