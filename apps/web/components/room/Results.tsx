"use client";

import { PLAYER_COLORS, type RankEntry, type RoomView } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "../../lib/i18n/locale";
import { useValueText } from "../../lib/i18n/useValueText";
import { gameName } from "../../lib/lobby";
import { describeEntry, formatEntry, formatValue, type ValueText } from "../../lib/resultText";
import { useRoomStore } from "../../lib/room-store";
import { rankingRows, type ShareRow } from "../../lib/shareCard";
import type { AppMsg } from "../../lib/ws";
import { Button } from "../ui/Button";
import { ShareButtons } from "./ShareButtons";

// 라운드 결과와 최종 결과 (SPEC Q17·Q18·Q43).
// 라운드 결과는 이번 라운드 순위만, 최종 결과는 누적 점수. 1인 경기는 순위 대신 자기 기록.

function nicknameOf(view: RoomView, playerId: string, leftLabel: string): string {
  return view.players.find((p) => p.id === playerId)?.nickname ?? leftLabel;
}

function colorOf(view: RoomView, playerId: string): string | undefined {
  const index = view.players.find((p) => p.id === playerId)?.index;
  return index === undefined ? undefined : PLAYER_COLORS[index]?.fill;
}

/** 순위 목록. 1등만 금색으로 띄운다 */
export function Scoreboard({
  view,
  me,
  ranking,
  gameId,
}: {
  view: RoomView;
  me: string | null;
  ranking: readonly RankEntry[];
  /** null이면 점수로 본다 (최종 순위는 총점) */
  gameId: string | null;
}) {
  const t = useTranslations("results");
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  return (
    <ol className="flex flex-col gap-2" data-testid="scoreboard" data-rows={ranking.length}>
      {ranking.map((e) => (
        <li
          key={e.playerId}
          data-rank={e.rank}
          data-player={nicknameOf(view, e.playerId, t("leftPlayer"))}
          className={[
            "flex items-center gap-3 rounded-2xl px-3 py-2.5",
            e.rank === 1
              ? "bg-gold text-ink border-ink border-[3px] font-bold shadow-[0_3px_0_var(--color-gold-deep)]"
              : "bg-ground-up",
          ].join(" ")}
        >
          <span className="w-6 shrink-0 text-center text-lg font-bold tabular-nums">{e.rank}</span>
          <span
            className="border-ink size-3.5 shrink-0 rounded-full border-2"
            style={{ background: colorOf(view, e.playerId) }}
            aria-hidden
          />
          <span className="truncate">{nicknameOf(view, e.playerId, t("leftPlayer"))}</span>
          {e.playerId === me && <span className="shrink-0 text-xs opacity-70">{t("me")}</span>}
          <span className="ml-auto shrink-0 font-bold tabular-nums">
            {/* 기록이 없으면(못 끝냄) 순위만 (SPEC M5-31) */}
            {formatEntry(gameId, e, tValue, lang)}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * 라운드 결과: 이번 라운드 순위만, 6초 뒤 서버가 다음으로 넘긴다 (Q18).
 * 보여 주는 값은 페이즈가 roundResult로 바뀐 순간 쌓인 **이 라운드 기록**(history 마지막)이다. 서버는 다음 라운드의
 * round·최종 result를 페이즈 전환보다 먼저 보내므로(ARCHITECTURE §6.2), 지금 round·result를 읽으면 그 사이에
 * 다음 게임 단위로 잠깐 다시 그려진다 (눈치 숫자 "2" → 구구단 "2점"). 결과 중 재접속하면 history가 비어 있어 지금 값을 쓴다
 */
export function RoundResult({ view, me }: { view: RoomView; me: string | null }) {
  const t = useTranslations("results");
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const result = useRoomStore((s) => s.result);
  const round = useRoomStore((s) => s.round);
  const history = useRoomStore((s) => s.history);
  const solo = view.players.length === 1;
  const record =
    history.at(-1) ??
    (result && round
      ? { round: round.round, gameId: round.gameId, ranking: result.ranking }
      : null);
  if (!record) return null;

  const mine = record.ranking.find((e) => e.playerId === me);
  const shown = describeEntry(record.gameId, mine, tValue, lang, true);
  const last = record.round >= view.settings.rounds.length;

  return (
    <section className="flex flex-1 flex-col gap-4" data-testid="round-result">
      <header className="text-center">
        <h2 className="text-2xl font-bold">{t("roundEnd", { round: record.round })}</h2>
        <p className="text-chalk-dim text-sm">{gameName(record.gameId, lang)}</p>
      </header>

      {solo ? (
        <p className="py-6 text-center">
          <span className="text-gold block text-5xl font-bold tabular-nums">{shown.main}</span>
          {shown.sub && (
            <span className="block text-lg font-bold tabular-nums" data-testid="record-sub">
              {shown.sub}
            </span>
          )}
          <span className="text-chalk-dim text-sm">{t("myRecord")}</span>
        </p>
      ) : (
        <Scoreboard view={view} me={me} ranking={record.ranking} gameId={record.gameId} />
      )}

      <p className="text-chalk-dim mt-auto text-center text-sm">
        {last ? t("nextFinal") : t("nextRound", { round: record.round + 1 })}
      </p>
    </section>
  );
}

/** 최종 결과: 누적 점수. 방장은 다시 하기, 아니면 30초 뒤 로비로 (Q43) */
export function FinalResult({
  view,
  me,
  send,
}: {
  view: RoomView;
  me: string | null;
  send: (msg: AppMsg) => boolean;
}) {
  const t = useTranslations("results");
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const result = useRoomStore((s) => s.result);
  const history = useRoomStore((s) => s.history);
  const isHost = me === view.hostId;
  const solo = view.players.length === 1;

  return (
    <section className="flex flex-1 flex-col gap-4" data-testid="final-result">
      <header className="text-center">
        <h2 className="text-3xl font-bold">{solo ? t("soloTitle") : t("finalTitle")}</h2>
        <p className="text-chalk-dim text-sm">{t("roundsDone", { count: history.length })}</p>
      </header>

      {solo ? (
        // 1인 경기는 순위·총점이 늘 같은 값이라 라운드별 기록을 보여 준다 (Q17)
        <ol className="flex flex-col gap-2" data-testid="solo-records">
          {history.map((r) => (
            <li
              key={r.round}
              className="bg-ground-up flex items-center gap-3 rounded-2xl px-3 py-2.5"
              data-round={r.round}
            >
              <span className="text-chalk-dim w-6 shrink-0 text-center text-sm tabular-nums">
                {r.round}
              </span>
              <span className="truncate">{gameName(r.gameId, lang)}</span>
              <span className="ml-auto shrink-0 font-bold tabular-nums">
                {formatMine(r.gameId, r.ranking, me, tValue, lang)}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        result && <Scoreboard view={view} me={me} ranking={result.ranking} gameId={null} />
      )}

      <div className="mt-auto flex flex-col gap-2">
        {/* 1인 경기는 최종 순위가 늘 1등·0점이라, 줄을 "라운드 · 게임 이름 · 기록"으로 바꿔 공유한다 (Q17) */}
        <ShareButtons
          title={solo ? t("myRecord") : t("finalTitle")}
          rows={
            solo
              ? soloRows(history, me, colorOf(view, me ?? "") ?? "#9aa5b1", tValue, lang)
              : rankingRows(
                  view,
                  result?.ranking ?? [],
                  (v) => formatValue(null, v, undefined, tValue, lang),
                  t("leftPlayer"),
                )
          }
          rounds={history.length}
          code={view.code}
        />
        {isHost ? (
          <Button tone="primary" block onClick={() => send({ t: "rematch" })}>
            {t("rematch")}
          </Button>
        ) : (
          <p className="text-chalk-dim text-center text-sm">{t("waitingRematch")}</p>
        )}
        <p className="text-chalk-faint text-center text-xs">{t("backToLobby")}</p>
      </div>
    </section>
  );
}

/** 1인 경기 공유용: 줄마다 라운드 번호 · 게임 이름 · 그 게임의 기록 */
function soloRows(
  history: readonly { round: number; gameId: string; ranking: readonly RankEntry[] }[],
  me: string | null,
  color: string,
  tValue: ValueText,
  lang: Locale,
): ShareRow[] {
  return history.map((r) => ({
    rank: r.round,
    nickname: gameName(r.gameId, lang),
    value: formatMine(r.gameId, r.ranking, me, tValue, lang),
    color,
  }));
}

/** 라운드 순위표에서 내 줄을 글로 (1인 경기의 라운드별 기록) */
function formatMine(
  gameId: string,
  ranking: readonly RankEntry[],
  me: string | null,
  tValue: ValueText,
  lang: Locale,
): string {
  const mine = ranking.find((e) => e.playerId === me);
  return formatEntry(gameId, mine, tValue, lang, true);
}
