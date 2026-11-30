"use client";

// 개발용 진단 창 (방 주소에 ?diag=1). 사람마다 진행(lane) 게임에서 프레임·스냅샷·상대 멈춤 요약을 0.5초마다 보여 준다
// (lib/netcode/laneDiag.ts). 프레임마다 바뀌는 값이라 React state가 아니라 DOM에 바로 쓴다
import { useEffect, useRef, useState, type RefObject } from "react";
import { createDiagSink, type DiagSink } from "../../lib/devDiagSink";
import type { LaneDiag } from "../../lib/netcode/laneDiag";

/** 수집 서버로 요약을 보내는 간격 */
const SEND_MS = 2000;

const KEY = "hocade-diag";

/** 주소에 ?diag가 있으면 켠다. 같은 탭 안에서는 주소가 바뀌어도 켜진 채로 둔다 (sessionStorage) */
export function useDiagFlag(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let flag = new URLSearchParams(window.location.search).has("diag");
    try {
      if (flag) sessionStorage.setItem(KEY, "1");
      else flag = sessionStorage.getItem(KEY) === "1";
    } catch {
      // 저장소를 못 쓰면 주소만 본다
    }
    setOn(flag);
  }, []);
  return on;
}

export function DevLaneDiag({ diag }: { diag: RefObject<LaneDiag | null> }) {
  const [open, setOpen] = useState(true);
  const text = useRef<HTMLPreElement>(null);
  const sink = useRef<DiagSink | null>(null);

  // 맥의 수집 서버로도 보낸다 (scripts/diag-collector.mjs) — 화면을 캡처해 옮기지 않아도 된다
  useEffect(() => {
    const out = createDiagSink(`room ${window.location.pathname}`);
    sink.current = out;
    const id = setInterval(() => {
      const summary = diag.current?.summary();
      if (summary) out.send(summary.replaceAll("\n", " | "));
    }, SEND_MS);
    return () => {
      clearInterval(id);
      out.dispose();
      sink.current = null;
    };
  }, [diag]);

  useEffect(() => {
    const id = setInterval(() => {
      if (text.current)
        text.current.textContent = diag.current?.summary() ?? "플레이가 시작되면 잽니다";
    }, 500);
    return () => clearInterval(id);
  }, [diag]);

  const button = "rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-900";
  return (
    <div
      className="fixed inset-x-2 top-2 z-50 rounded bg-slate-900/85 p-2 text-white"
      data-testid="lane-diag"
    >
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-sm font-bold">진단</h2>
        <button
          type="button"
          className={button}
          onClick={() => {
            diag.current?.reset();
            sink.current?.send("---- 처음부터 ----");
          }}
        >
          처음부터
        </button>
        <button type="button" className={button} onClick={() => setOpen((o) => !o)}>
          {open ? "접기" : "펴기"}
        </button>
      </div>
      <pre
        ref={text}
        className={`${open ? "" : "hidden"} whitespace-pre-wrap break-all rounded bg-white p-2 text-[11px] leading-4 text-slate-900`}
      />
    </div>
  );
}
