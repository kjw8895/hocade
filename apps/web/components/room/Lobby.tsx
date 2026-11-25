"use client";

import { PLAYER_COLORS, type RoomSettings, type RoomView } from "@hocade/shared";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import {
  DIFFICULTY_OPTIONS,
  GAME_OPTIONS,
  ROUND_COUNTS,
  capacityOptions,
  difficultyName,
  gameName,
  withRoundCount,
  withRoundGame,
} from "../../lib/lobby";
import { useRoomStore } from "../../lib/room-store";
import type { AppMsg } from "../../lib/ws";
import { ReactionBar } from "./Reactions";

// 로비 (ARCHITECTURE §11.1): 참가자 목록, 방장 설정(정원·라운드 수·라운드별 게임·난이도), 링크·QR·코드 공유.
// 화면은 서버가 보낸 상태를 그리고, 바꾸고 싶은 값은 보내기만 한다 (서버 권위). 방장 화면만 보낸 설정을
// 반영 전까지 먼저 보여 준다. 시작 버튼은 경기 화면(M3-6)과 함께 둔다 (서버 start 처리는 M3-1)

export function Lobby({ view, send }: { view: RoomView; send: (msg: AppMsg) => boolean }) {
  const me = useRoomStore((s) => s.me);
  const isHost = me === view.hostId;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-8 p-6" data-room-status="lobby">
      <Share code={view.code} />
      <Players view={view} me={me} isHost={isHost} send={send} />
      <Settings view={view} isHost={isHost} send={send} />
      <div className="sticky bottom-0 -mx-6 mt-auto bg-slate-50/90 px-6 py-3 backdrop-blur">
        <ReactionBar send={send} />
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
      <p className="text-sm text-slate-600">방 코드</p>
      <h1 className="text-5xl font-bold tracking-widest" data-room-code={code}>
        {code}
      </h1>
      {qr && (
        // eslint-disable-next-line @next/next/no-img-element -- data: URL QR은 최적화 대상이 아니다
        <img src={qr} alt="방 링크 QR 코드" width={192} height={192} className="rounded-lg" />
      )}
      <div className="flex w-full gap-2">
        <input
          className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          readOnly
          value={link}
          aria-label="방 링크"
          onFocus={(e) => e.target.select()}
        />
        <button
          type="button"
          className="rounded-lg bg-slate-200 px-4 text-sm font-bold"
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
            className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 shadow-sm"
            data-player={p.nickname}
            data-connected={p.connected}
          >
            <span
              className="size-4 shrink-0 rounded-full"
              style={{ background: PLAYER_COLORS[p.index]?.fill }}
              aria-hidden
            />
            <span className={p.connected ? "" : "text-slate-400"}>{p.nickname}</span>
            {p.id === view.hostId && (
              <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">방장</span>
            )}
            {p.id === me && <span className="text-xs text-slate-500">(나)</span>}
            {!p.connected && <span className="text-xs text-slate-400">연결 끊김</span>}
            {isHost && p.id !== me && (
              <button
                type="button"
                className="ml-auto text-sm text-red-600"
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
          {settings.rounds.length}라운드: {settings.rounds.map(gameName).join(", ")}
        </p>
        <p>난이도 {difficultyName(settings.difficulty)}</p>
        <p className="mt-2 text-slate-500">방장이 시작하기를 기다리는 중…</p>
      </section>
    );
  }

  const field = "flex items-center justify-between gap-3";
  const select = "rounded-lg border border-slate-300 bg-white px-2 py-1";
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
        <label key={i} className={field}>
          {i + 1}라운드 게임
          <select
            className={select}
            value={gameId}
            onChange={(e) => change((s) => withRoundGame(s, i, e.target.value))}
          >
            {GAME_OPTIONS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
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
        <p className="text-red-600" role="alert">
          {rejected === "notHost"
            ? "방장만 바꿀 수 있어요."
            : "지금 인원으로는 쓸 수 없는 설정이에요."}
        </p>
      )}
    </section>
  );
}
