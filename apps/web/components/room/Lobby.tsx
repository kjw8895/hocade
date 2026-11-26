"use client";

import { games } from "@hocade/games";
import {
  blockedRounds,
  PLAYER_COLORS,
  type ErrorCode,
  type RoomSettings,
  type RoomView,
} from "@hocade/shared";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import {
  DIFFICULTY_OPTIONS,
  GAME_OPTIONS,
  ROUND_COUNTS,
  badSettingsReason,
  capacityOptions,
  difficultyName,
  gameName,
  isDifficultyFixed,
  withRoundCount,
  withRoundGame,
} from "../../lib/lobby";
import { useRoomStore } from "../../lib/room-store";
import type { AppMsg } from "../../lib/ws";
import { Button } from "../ui/Button";
import { ReactionBar } from "./Reactions";

// 로비 (ARCHITECTURE §11.1): 참가자 목록, 방장 설정(정원·라운드 수·라운드별 게임·난이도), 링크·QR·코드 공유.
// 화면은 서버가 보낸 상태를 그리고, 바꾸고 싶은 값은 보내기만 한다 (서버 권위). 방장 화면만 보낸 설정을
// 반영 전까지 먼저 보여 준다. 시작 버튼은 방장에게만 보이고, 지금 인원으로 할 수 없는 라운드가 있으면
// blockedRounds로 표시하고 누르지 못하게 한다 (SPEC Q15) — 서버도 같은 함수로 막는다

export function Lobby({ view, send }: { view: RoomView; send: (msg: AppMsg) => boolean }) {
  const me = useRoomStore((s) => s.me);
  const isHost = me === view.hostId;
  return (
    <main
      className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 p-6 pb-0"
      data-room-status="lobby"
    >
      <Share code={view.code} />
      <Players view={view} me={me} isHost={isHost} send={send} />
      <Settings view={view} isHost={isHost} send={send} />
      <div className="bg-ground/95 sticky bottom-0 -mx-6 mt-auto flex flex-col gap-3 px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
        <ReactionBar send={send} />
        {isHost && <StartButton view={view} send={send} />}
      </div>
    </main>
  );
}

function Share({ code }: { code: string }) {
  const [link, setLink] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const url = `${window.location.origin}/${code}`;
    setLink(url);
    QRCode.toDataURL(url, { margin: 1, width: 192 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [code]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 클립보드를 쓸 수 없는 환경. 링크 칸을 직접 복사한다
    }
  }

  return (
    <section className="flex flex-col items-center gap-3 text-center">
      <p className="text-chalk-dim text-sm">방 코드</p>
      <h1 className="text-5xl font-bold tracking-widest" data-room-code={code}>
        {code}
      </h1>
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element -- data: URL QR은 최적화 대상이 아니다
        <img src={qr} alt="방 링크 QR 코드" width={192} height={192} className="rounded-lg" />
      )}
      <div className="flex w-full gap-2">
        <input
          className="bg-ground-up border-ink text-chalk min-w-0 flex-1 rounded-lg border-2 px-3 py-2 text-sm"
          readOnly
          value={link}
          aria-label="방 링크"
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="bg-ground-up border-ink text-chalk rounded-lg border-2 px-4 text-sm font-bold"
          onClick={copy}
        >
          {copied ? "복사됨" : "링크 복사"}
        </button>
      </div>
    </section>
  );
}

function Players({
  view,
  me,
  isHost,
  send,
}: {
  view: RoomView;
  me: string | null;
  isHost: boolean;
  send: (msg: AppMsg) => boolean;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-bold">
        참가자 {view.players.length}/{view.settings.capacity}
      </h2>
      <ul className="flex flex-col gap-2" data-players={view.players.length}>
        {view.players.map((p) => (
          <li
            key={p.id}
            className="bg-ground-up flex items-center gap-3 rounded-2xl px-3 py-2"
            data-player={p.nickname}
            data-connected={p.connected}
          >
            <span
              className="border-ink size-4 shrink-0 rounded-full border-2"
              style={{ background: PLAYER_COLORS[p.index]?.fill }}
              aria-hidden
            />
            <span className={p.connected ? "" : "text-chalk-faint"}>{p.nickname}</span>
            {p.id === view.hostId && (
              <span className="bg-gold text-ink rounded px-1.5 text-xs font-bold">방장</span>
            )}
            {p.id === me && <span className="text-chalk-dim text-xs">(나)</span>}
            {!p.connected && <span className="text-chalk-faint text-xs">연결 끊김</span>}
            {isHost && p.id !== me && (
              <button
                type="button"
                className="text-coral ml-auto text-sm"
                onClick={() => send({ t: "kick", target: p.id })}
              >
                내보내기
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * 설정 거부 문구. 서버는 badSettings 코드 하나만 보내므로 무엇이 걸렸는지는
 * 거부된 설정과 지금 인원으로 가린다 (서버 settingsAllowed와 같은 순서)
 */
function rejectedText(
  code: ErrorCode,
  settings: RoomSettings | null,
  playerCount: number,
): string {
  if (code === "notHost") return "방장만 바꿀 수 있어요.";
  switch (settings && badSettingsReason(settings, playerCount)) {
    case "capacity":
      return "지금 인원보다 작은 정원으로는 바꿀 수 없어요.";
    case "rounds":
      return "고를 수 없는 게임이 들어 있어요. 새로고침하고 다시 해 주세요.";
    case "difficulty":
      return "고를 수 없는 난이도예요. 새로고침하고 다시 해 주세요.";
    default:
      return "지금은 쓸 수 없는 설정이에요.";
  }
}

function Settings({
  view,
  isHost,
  send,
}: {
  view: RoomView;
  isHost: boolean;
  send: (msg: AppMsg) => boolean;
}) {
  const rejected = useRoomStore((s) => s.rejected);
  const rejectedSettings = useRoomStore((s) => s.rejectedSettings);
  const pending = useRoomStore((s) => s.pendingSettings);
  const proposeSettings = useRoomStore((s) => s.proposeSettings);
  // 방장 화면은 보낸 뒤 아직 반영되지 않은 설정을 먼저 보여 준다
  const settings = (isHost && pending) || view.settings;
  // 다음 변경은 렌더 때 잡힌 값이 아니라 이벤트 시점의 최신 값(보낸 설정 → 서버 값)에서 만든다.
  // 연달아 바꾸면 다시 그리기 전에 다음 이벤트가 올 수 있어, 렌더 값으로 만들면 앞의 변경이 되돌아간다
  const change = (update: (base: RoomSettings) => RoomSettings) => {
    const latest = useRoomStore.getState();
    const base = latest.pendingSettings ?? latest.view?.settings;
    if (!base) return;
    const next = update(base);
    if (send({ t: "settings", settings: next })) proposeSettings(next);
  };

  if (!isHost) {
    return (
      <section className="flex flex-col gap-1 text-sm" data-settings="readonly">
        <h2 className="mb-1 font-bold">설정</h2>
        <p>정원 {settings.capacity}명</p>
        <p>
          {settings.rounds.length}라운드:{" "}
          {settings.rounds
            .map((id) => (isDifficultyFixed(id) ? `${gameName(id)} (난이도 고정)` : gameName(id)))
            .join(", ")}
        </p>
        <p>난이도 {difficultyName(settings.difficulty)}</p>
        <p className="text-chalk-dim mt-2">방장이 시작하기를 기다리는 중…</p>
      </section>
    );
  }

  // 지금 인원으로 할 수 없는 라운드를 선택칸에도 표시한다 (버튼 비활성 이유가 어디인지 바로 보이게, Q15)
  const blocked = new Set(blockedRounds(settings.rounds, view.players.length, games));
  const field = "flex items-center justify-between gap-3";
  const select = "rounded-lg border-2 border-ink bg-ground-up text-chalk px-2 py-1";
  return (
    <section className="flex flex-col gap-3 text-sm" data-settings="host">
      <h2 className="font-bold">설정</h2>
      <label className={field}>
        정원
        <select
          className={select}
          value={settings.capacity}
          onChange={(e) => change((s) => ({ ...s, capacity: Number(e.target.value) }))}
        >
          {capacityOptions(view.players.length).map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.value}명
            </option>
          ))}
        </select>
      </label>
      <label className={field}>
        라운드 수
        <select
          className={select}
          value={settings.rounds.length}
          onChange={(e) => change((s) => withRoundCount(s, Number(e.target.value)))}
        >
          {ROUND_COUNTS.map((n) => (
            <option key={n} value={n}>
              {n}라운드
            </option>
          ))}
        </select>
      </label>
      {settings.rounds.map((gameId, i) => (
        // 배지는 label 밖에 둔다. 안에 넣으면 select 이름이 "N라운드 게임 난이도 고정"이 돼
        // 난이도 라벨과 겹친다. 그래서 select 이름은 aria-label로 직접 준다
        <div key={i} className={field} data-blocked={blocked.has(i) || undefined}>
          <span>{i + 1}라운드 게임</span>
          <span className="flex items-center gap-2">
            <select
              aria-label={`${i + 1}라운드 게임`}
              className={blocked.has(i) ? `${select} border-coral text-coral` : select}
              value={gameId}
              onChange={(e) => change((s) => withRoundGame(s, i, e.target.value))}
            >
              {GAME_OPTIONS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            {/* 난이도가 하나뿐인 게임은 방 난이도를 무시한다 (SPEC Q3) */}
            {isDifficultyFixed(gameId) && (
              <span className="text-chalk-dim text-xs" data-fixed-difficulty>
                난이도 고정
              </span>
            )}
          </span>
        </div>
      ))}
      <label className={field}>
        난이도
        <select
          className={select}
          value={settings.difficulty}
          onChange={(e) => change((s) => ({ ...s, difficulty: e.target.value }))}
        >
          {DIFFICULTY_OPTIONS.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      {rejected && (
        <p className="text-coral" role="alert">
          {rejectedText(rejected, rejectedSettings, view.players.length)}
        </p>
      )}
    </section>
  );
}

/**
 * 시작 버튼 (SPEC Q15). 지금 인원으로 할 수 없는 라운드가 하나라도 있으면 누를 수 없다.
 * 서버도 start에 같은 검사를 하므로(badSettings) 이 버튼은 미리 알려 주는 역할이다.
 * 인원은 자리 수로 센다 — 유예 중(연결 끊김)인 사람도 아직 자리를 갖고 있다 (ARCHITECTURE §6.3)
 */
function StartButton({ view, send }: { view: RoomView; send: (msg: AppMsg) => boolean }) {
  const pending = useRoomStore((s) => s.pendingSettings);
  const settings = pending ?? view.settings;
  const blocked = blockedRounds(settings.rounds, view.players.length, games);

  return (
    <div className="flex flex-col gap-2">
      {blocked.length > 0 && (
        <p className="text-coral text-sm" role="alert" data-testid="blocked-rounds">
          {blocked.map((i) => `${i + 1}라운드`).join(", ")}는 지금 인원({view.players.length}명)으로
          할 수 없어요. 게임을 바꾸거나 친구를 더 부르세요.
        </p>
      )}
      <Button
        tone="primary"
        block
        disabled={blocked.length > 0}
        data-testid="start"
        onClick={() => send({ t: "start" })}
      >
        시작하기
      </Button>
    </div>
  );
}
