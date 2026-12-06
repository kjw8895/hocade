"use client";

import { PLAYER_COLORS, type RankEntry, type RoomView } from "@hocade/shared";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "../../lib/i18n/locale";
import { useValueText } from "../../lib/i18n/useValueText";
import { gameName } from "../../lib/lobby";
import { describeEntry, formatEntry, formatValue, type ValueText } from "../../lib/resultText";
import { splitPodium, type Step } from "../../lib/podium";
import { useRoomStore } from "../../lib/room-store";
import { rankingRows, type ShareRow } from "../../lib/shareCard";
import type { AppMsg } from "../../lib/ws";
import { Button } from "../ui/Button";
import { Figure } from "./Figure";
import { ReactionBubble } from "./Reactions";
import { ShareButtons } from "./ShareButtons";

// 라운드 결과와 최종 결과 (SPEC Q17·Q18·Q43).
// 라운드 결과는 이번 라운드 순위만, 최종 결과는 누적 점수(시상대 + 목록, 캐릭터와 1등 왕관. SPEC M10-31).
// 1인 경기는 순위 대신 자기 기록.

function nicknameOf(view: RoomView, playerId: string, leftLabel: string): string {
  return view.players.find((p) => p.id === playerId)?.nickname ?? leftLabel;
}

/** 방 입장 순서 = 캐릭터 색 번호. 나간 사람은 undefined */
function indexOf(view: RoomView, playerId: string): number | undefined {
  return view.players.find((p) => p.id === playerId)?.index;
}

function colorOf(view: RoomView, playerId: string): string | undefined {
  const index = indexOf(view, playerId);
  return index === undefined ? undefined : PLAYER_COLORS[index]?.fill;
}

/** 라운드 순위 목록. 1등만 금색으로 띄운다. 색 점 대신 캐릭터 (SPEC M10-33) */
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
            "relative flex items-center gap-3 rounded-2xl px-3 py-1",
            e.rank === 1
              ? "bg-gold text-ink border-ink border-[3px] font-bold shadow-[0_3px_0_var(--color-gold-deep)]"
              : "bg-ground-up",
          ].join(" ")}
        >
          <span className="w-6 shrink-0 text-center text-lg font-bold tabular-nums">{e.rank}</span>
          <Figure pose="idle" colorIndex={indexOf(view, e.playerId)} height={36} />
          <ReactionBubble playerId={e.playerId} place="-top-3 left-14" />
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
    <section className="flex min-h-0 flex-1 flex-col gap-4" data-testid="final-result">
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
        result && <FinalBoard view={view} me={me} ranking={result.ranking} />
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

/** 시상대 받침: 색과 높이(px). 순위 숫자를 따른다 (lib/podium) */
const STEP_STYLE: Record<Step, { className: string; height: number }> = {
  gold: { className: "bg-gold", height: 88 },
  silver: { className: "bg-silver", height: 62 },
  bronze: { className: "bg-bronze", height: 46 },
};

/**
 * 최종 순위 (SPEC M10-31): 앞 3명은 시상대(캐릭터 → 이름 → 점수 알약 → 순위 받침, 1등은 만세 + 왕관),
 * 4등부터는 "순위 · 작은 캐릭터 · 이름 · 점수" 목록. 문서 순서는 순위표 그대로(1·2·3)이고 시상대의 보이는 자리만
 * CSS order로 2·1·3이다. E2E는 라운드 순위표와 같이 `scoreboard` 안의 li[data-rank][data-player]를 읽는다
 */
function FinalBoard({
  view,
  me,
  ranking,
}: {
  view: RoomView;
  me: string | null;
  ranking: readonly RankEntry[];
}) {
  const t = useTranslations("results");
  const tValue = useValueText();
  const lang = useLocale() as Locale;
  const { podium, rest } = splitPodium(ranking);
  const name = (id: string) => nicknameOf(view, id, t("leftPlayer"));
  const score = (e: RankEntry) => formatEntry(null, e, tValue, lang);
  const mine = (id: string) =>
    id === me && <span className="text-chalk-dim shrink-0 text-xs font-normal">{t("me")}</span>;

  return (
    // 경기 화면은 높이가 화면에 고정(h-dvh, overflow-hidden)이라, 12명이면 순위만 스크롤하고 공유·다시 하기 버튼은 남긴다
    <div
      className="flex min-h-0 flex-col gap-2 overflow-y-auto"
      data-testid="scoreboard"
      data-rows={ranking.length}
    >
      <ol
        className="border-ink flex items-end justify-center gap-1.5 border-b-[3px] pt-2"
        data-testid="podium"
      >
        {podium.map(({ entry: e, order, step, crowned }) => (
          <li
            key={e.playerId}
            data-rank={e.rank}
            data-player={name(e.playerId)}
            className="relative flex max-w-28 min-w-0 flex-1 flex-col items-center"
            style={{ order }}
          >
            <ReactionBubble playerId={e.playerId} place="top-0 right-0" />
            <Figure
              pose={crowned ? "cheer" : "idle"}
              colorIndex={indexOf(view, e.playerId)}
              crown={crowned}
              height={crowned ? 88 : 64}
            />
            <span className="mt-0.5 flex max-w-full items-baseline gap-1 text-sm font-bold">
              <span className="truncate">{name(e.playerId)}</span>
              {mine(e.playerId)}
            </span>
            <span className="bg-chalk text-ink mt-1 rounded-full px-2.5 text-sm font-bold tabular-nums">
              {score(e)}
            </span>
            <span
              className={`${STEP_STYLE[step].className} border-ink text-ink mt-1 flex w-full justify-center rounded-t-xl border-[3px] border-b-0 pt-1 text-2xl font-bold tabular-nums`}
              style={{ height: STEP_STYLE[step].height }}
            >
              {e.rank}
            </span>
          </li>
        ))}
      </ol>
      {rest.length > 0 && (
        <ol className="flex flex-col gap-1.5" data-testid="final-rest">
          {rest.map((e) => (
            <li
              key={e.playerId}
              data-rank={e.rank}
              data-player={name(e.playerId)}
              className="bg-ground-up relative flex items-center gap-2 rounded-2xl px-3 py-1"
            >
              <span className="w-6 shrink-0 text-center text-lg font-bold tabular-nums">
                {e.rank}
              </span>
              <Figure pose="idle" colorIndex={indexOf(view, e.playerId)} height={36} />
              <ReactionBubble playerId={e.playerId} place="-top-3 left-14" />
              <span className="truncate">{name(e.playerId)}</span>
              {mine(e.playerId)}
              <span className="ml-auto shrink-0 font-bold tabular-nums">{score(e)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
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
