"use client";

import { EMOJI_IDS, FEATURES, PLAYER_COLORS, reactionsOpen } from "@hocade/shared";
import { useTranslations } from "next-intl";
import Image from "next/image";
import { REACTION_IMAGE } from "../../lib/reactions";
import { useRoomStore } from "../../lib/room-store";
import type { AppMsg } from "../../lib/ws";
import { IconButton } from "../ui/Button";

// 이모지 반응 (SPEC Q8·Q30). 정해진 8종 그림만 보낸다. 로비·라운드 결과·최종 결과에서만 쓴다 (M7-14, REACTION_PHASES).
// 받은 반응은 보낸 사람 자리 줄(로비 참가자, 결과표)의 닉네임 오른쪽에 ReactionBubble로 잠깐 띄운다.
// 자리 줄이 없는 화면(라운드 결과 앞 공개 구간, 1인 결과)에서만 ReactionOverlay로 화면 위쪽에 띄운다.
// FEATURES.reactions가 꺼져 있으면 모두 그리지 않는다 (M2-18). 호출부는 그대로 두어 다시 켜면 돌아온다

/** 지금 페이즈에서 반응을 쓰는가. 꺼져 있거나 카운트다운·플레이 중이면 false */
function useReactionsOpen(): boolean {
  const phase = useRoomStore((s) => s.view?.phase);
  return FEATURES.reactions && phase !== undefined && reactionsOpen(phase);
}

/**
 * 자리 줄 반응: 그 참가자가 보낸 반응 중 가장 최근 것 하나를 줄 안의 한 칸으로 그린다.
 * 가로 줄은 닉네임과 뒤 표시(방장·나) 다음, ml-auto 요소(기록·강퇴) 앞에 둔다. 겹쳐 띄우면 닉네임을 가린다.
 * 줄 높이(캐릭터 36px) 안에 들어가는 36px라 줄 높이가 바뀌지 않는다. 오른쪽 끝 요소는 ml-auto라 움직이지 않는다.
 * floating이면 겹쳐 띄운다(부모는 relative): 세로로 쌓는 시상대는 닉네임이 캐릭터 아래라 캐릭터 오른쪽 위에 둔다.
 * 누르는 것을 막지 않게 pointer-events-none. 같은 그림을 연달아 보내도 key가 바뀌어 다시 튀어나온다
 */
export function ReactionBubble({
  playerId,
  floating = false,
}: {
  playerId: string;
  floating?: boolean;
}) {
  const t = useTranslations("reactions");
  const open = useReactionsOpen();
  const latest = useRoomStore((s) => s.reactions.filter((r) => r.from === playerId).at(-1));
  if (!open || !latest) return null;
  return (
    <span
      key={latest.key}
      className={`reaction-pop pointer-events-none drop-shadow-[0_3px_0_rgba(0,0,0,0.35)] ${
        floating ? "absolute top-0 right-0 z-10 size-12" : "size-9 shrink-0"
      }`}
      data-reaction={latest.e}
    >
      <Image
        src={REACTION_IMAGE[latest.e]}
        alt={t(latest.e)}
        width={floating ? 48 : 36}
        height={floating ? 48 : 36}
      />
    </span>
  );
}

/**
 * 화면 위쪽 반응 표시. 자리 줄이 없는 화면에서만 MatchScreen이 그린다 (공개 구간, 1인 결과).
 * 누르는 것을 막지 않게 pointer-events-none
 */
export function ReactionOverlay() {
  const t = useTranslations("reactions");
  const open = useReactionsOpen();
  const reactions = useRoomStore((s) => s.reactions);
  const players = useRoomStore((s) => s.view?.players);
  if (!open || reactions.length === 0) return null;
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-24 z-20 flex flex-wrap justify-center gap-2 px-4"
      aria-live="polite"
      data-reactions
    >
      {reactions.map((r) => {
        const player = players?.find((p) => p.id === r.from);
        return (
          <div
            key={r.key}
            className="reaction-pop bg-chalk text-ink border-ink flex items-center gap-1 rounded-full border-2 py-1 pr-3 pl-1"
            data-reaction={r.e}
            data-from={player?.nickname ?? ""}
          >
            <Image src={REACTION_IMAGE[r.e]} alt={t(r.e)} width={36} height={36} />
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
  const open = useReactionsOpen();
  if (!open) return null;
  return (
    <div className="flex justify-between gap-1" role="group" aria-label={t("bar")}>
      {EMOJI_IDS.map((e) => (
        <IconButton key={e} aria-label={t(e)} onClick={() => send({ t: "react", e })}>
          <Image src={REACTION_IMAGE[e]} alt="" width={36} height={36} />
        </IconButton>
      ))}
    </div>
  );
}
