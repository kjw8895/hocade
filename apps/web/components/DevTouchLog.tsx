"use client";

// 개발용 진단 (SPEC M5-53): 실기기(iOS)에서 조이스틱을 움직이며 A를 누르면 씹히는 문제를 보려고, 조작부(조이스틱·버튼)의
// 포인터·터치 이벤트를 시간순으로 기록한다. 페이지가 write로 게임 쪽 기록(프레임 읽기, 걸음 판정)을 끼워 넣는다.
// 데모 페이지(/dev/*)에서만 쓴다. 프레임마다 바뀌는 값이라 React state가 아니라 DOM에 바로 쓴다
import { useEffect, useRef, useState } from "react";
import { createDiagSink, type DiagSink } from "../lib/devDiagSink";

export interface DevLogHandle {
  write(text: string): void;
}

/** 기록을 몇 줄까지 보여 주는가 */
const LOG_MAX = 80;
const POINTER_EVENTS = [
  "pointerdown",
  "pointerup",
  "pointercancel",
  "gotpointercapture",
  "lostpointercapture",
] as const;
const TOUCH_EVENTS = ["touchstart", "touchend", "touchcancel"] as const;
/** 조작부. 버튼 안쪽 요소(쿨타임 덮개 등)에 닿아도 버튼으로 본다 */
const CONTROLS =
  "[data-testid='touch-joystick'], [data-testid='touch-action1'], [data-testid='touch-action2']";

/** 이벤트가 닿은 조작부 이름 (joystick·action1·action2), 조작부가 아니면 null */
const where = (t: EventTarget | null) => {
  if (!(t instanceof Element)) return null;
  return (
    t
      .closest(CONTROLS)
      ?.getAttribute("data-testid")
      ?.replace(/^touch-/, "") ?? null
  );
};

export function DevTouchLog({
  handle,
  floating = false,
}: {
  /** 페이지가 게임 쪽 기록을 끼워 넣을 손잡이 */
  handle: { current: DevLogHandle | null };
  /** 게임 화면 위에 접었다 펴는 작은 창으로 띄운다 */
  floating?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const logEl = useRef<HTMLPreElement>(null);
  /** 맥의 수집 서버로도 보낸다 (scripts/diag-collector.mjs) */
  const sink = useRef<DiagSink | null>(null);
  const state = useRef({
    lines: [] as string[],
    t0: null as number | null,
    ids: { p: new Map<number, number>(), t: new Map<number, number>() },
    /** 마지막 기록 이후 조이스틱 이동 수와 좌우 방향이 바뀐 수 */
    moves: 0,
    flips: 0,
    lastX: null as number | null,
    lastDir: 0,
  });

  useEffect(() => {
    const s = state.current;
    const out = createDiagSink(window.location.pathname);
    sink.current = out;
    /** iOS는 손가락 번호가 큰 음수라 읽기 어렵다: 처음 본 순서대로 1, 2, 3 … (포인터·터치 번호는 따로 센다) */
    const short = (kind: "p" | "t", id: number) => {
      const m = s.ids[kind];
      if (!m.has(id)) m.set(id, m.size + 1);
      return `${kind}${m.get(id)!}`;
    };
    const push = (text: string) => {
      const now = performance.now();
      s.t0 ??= now;
      const line = `${Math.round(now - s.t0)}ms ${text}`;
      s.lines.push(line);
      out.send(line);
      if (s.lines.length > LOG_MAX) s.lines.splice(0, s.lines.length - LOG_MAX);
      if (logEl.current) logEl.current.textContent = [...s.lines].reverse().join("\n");
    };
    /** 조이스틱 이동은 줄이 너무 많아 다음 기록 앞에 개수로만 적는다 */
    const write = (text: string) => {
      if (s.moves > 0) {
        push(`  (조이스틱 이동 ${s.moves}번, 좌우 전환 ${s.flips}번)`);
        s.moves = 0;
        s.flips = 0;
      }
      push(text);
    };
    handle.current = { write };

    const onMove = (e: PointerEvent) => {
      if (where(e.target) !== "joystick") return;
      s.moves += 1;
      if (s.lastX !== null) {
        const dir = Math.sign(e.clientX - s.lastX);
        if (dir !== 0 && s.lastDir !== 0 && dir !== s.lastDir) s.flips += 1;
        if (dir !== 0) s.lastDir = dir;
      }
      s.lastX = e.clientX;
    };
    const onPointer = (e: PointerEvent) => {
      const at = where(e.target);
      // 취소는 어디서 났든 적는다 (iOS가 제스처로 가져간 경우)
      if (at || e.type === "pointercancel") {
        write(`${e.type} ${short("p", e.pointerId)} → ${at ?? "다른 곳"}`);
      }
      if (at === "joystick" && e.type !== "pointerdown") s.lastX = null;
    };
    const onTouch = (e: TouchEvent) => {
      const changed = [...e.changedTouches]
        .map((t) => ({ id: t.identifier, at: where(t.target) }))
        .filter((t) => t.at !== null || e.type === "touchcancel");
      if (changed.length === 0) return;
      const list = changed.map((t) => `${short("t", t.id)} ${t.at ?? "다른 곳"}`).join(", ");
      write(`${e.type} [${list}] 닿은 손가락 ${e.touches.length}`);
    };
    // capture 단계라 버튼·조이스틱·캔버스 핸들러보다 먼저, setPointerCapture로 대상이 바뀌어도 기록된다
    const opts = { capture: true, passive: true };
    document.addEventListener("pointermove", onMove, opts);
    for (const t of POINTER_EVENTS) document.addEventListener(t, onPointer, opts);
    for (const t of TOUCH_EVENTS) document.addEventListener(t, onTouch, opts);
    return () => {
      out.dispose();
      sink.current = null;
      handle.current = null;
      document.removeEventListener("pointermove", onMove, true);
      for (const t of POINTER_EVENTS) document.removeEventListener(t, onPointer, true);
      for (const t of TOUCH_EVENTS) document.removeEventListener(t, onTouch, true);
    };
  }, [handle]);

  const clear = () => {
    const s = state.current;
    s.lines = [];
    s.t0 = null;
    s.ids.p.clear();
    s.ids.t.clear();
    s.moves = 0;
    s.flips = 0;
    if (logEl.current) logEl.current.textContent = "";
    sink.current?.send("---- 지우기 ----");
  };

  const button = "rounded bg-slate-200 px-2 py-0.5 text-xs text-slate-900";
  return (
    <div
      className={
        floating
          ? "fixed inset-x-2 top-2 z-50 rounded bg-slate-900/85 p-2 text-white"
          : "mt-4 mb-48"
      }
    >
      <div className="mb-1 flex items-center gap-2">
        <h2 className="text-sm font-bold">이벤트 기록 (최근이 위)</h2>
        <button type="button" className={button} onClick={clear}>
          지우기
        </button>
        {floating && (
          <button type="button" className={button} onClick={() => setOpen((o) => !o)}>
            {open ? "접기" : "펴기"}
          </button>
        )}
      </div>
      <pre
        data-testid="event-log"
        ref={logEl}
        className={`${open ? "" : "hidden"} ${floating ? "max-h-[30vh]" : "max-h-[40vh]"} overflow-y-auto whitespace-pre-wrap break-all rounded bg-white p-2 text-[11px] leading-4 text-slate-900`}
      />
    </div>
  );
}
