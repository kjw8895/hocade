"use client";

import type { InputAction } from "@hocade/shared";
import { useEffect, useRef } from "react";
import { joystickVector, touchLayout, type TouchState } from "../lib/input/touch";

const RADIUS = 48;
/** 쿨타임 동안 버튼을 덮는 어두운 부채꼴 (남은 비율만큼, 12시부터 시계 방향으로 줄어든다) */
/** 쿨타임 음영. globals.css의 --color-ink(#1b1e2a)와 같은 색 (SPEC Q50) */
const SHADE = "rgba(27, 30, 42, 0.6)";

export interface TouchControlsProps {
  actions: readonly InputAction[];
  /** 갱신할 상태 객체. 프레임마다 바뀌므로 React state가 아니라 이 객체를 직접 바꾼다 */
  state: TouchState;
}

/**
 * 가상 조이스틱(왼쪽 아래)과 버튼(오른쪽 아래)을 화면 위에 겹쳐 그린다.
 * 매니페스트 input.actions에 선언된 것만 배치한다. 보이는 조건(터치 기기)은 부모가 정한다.
 * 버튼 쿨타임(state.cooldown)은 프레임마다 읽어 DOM 스타일로 직접 그린다 (React state를 거치지 않는다).
 */
export function TouchControls({ actions, state }: TouchControlsProps) {
  const layout = touchLayout(actions);
  const knob = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const gauges = useRef<Partial<Record<"action1" | "action2", HTMLSpanElement | null>>>({});

  useEffect(() => {
    if (layout.buttons.length === 0) return;
    const shown: Record<string, number> = {};
    let frame = 0;
    const draw = () => {
      for (const action of ["action1", "action2"] as const) {
        const el = gauges.current[action];
        if (!el) continue;
        const r = Math.round(Math.min(1, Math.max(0, state.cooldown[action])) * 100) / 100;
        if (shown[action] === r) continue;
        shown[action] = r;
        el.style.background = r > 0 ? `conic-gradient(${SHADE} ${r * 360}deg, transparent 0)` : "";
        el.dataset.cooldown = String(r);
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [state, layout.buttons.length]);

  const setKnob = (x: number, y: number) => {
    if (knob.current) knob.current.style.transform = `translate(${x * RADIUS}px, ${y * RADIUS}px)`;
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 flex select-none items-end justify-between p-6">
      {layout.joystick ? (
        <div
          data-testid="touch-joystick"
          className="pointer-events-auto relative flex h-32 w-32 touch-none items-center justify-center rounded-full bg-chalk/10"
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId };
            e.currentTarget.setPointerCapture(e.pointerId);
            state.move = joystickVector(origin.current, { x: e.clientX, y: e.clientY }, RADIUS);
            setKnob(state.move.x, state.move.y);
          }}
          onPointerMove={(e) => {
            if (origin.current?.id !== e.pointerId) return;
            state.move = joystickVector(origin.current, { x: e.clientX, y: e.clientY }, RADIUS);
            setKnob(state.move.x, state.move.y);
          }}
          onPointerUp={(e) => {
            if (origin.current?.id !== e.pointerId) return;
            origin.current = null;
            state.move = { x: 0, y: 0 };
            setKnob(0, 0);
          }}
          onPointerCancel={() => {
            origin.current = null;
            state.move = { x: 0, y: 0 };
            setKnob(0, 0);
          }}
        >
          <div ref={knob} className="h-14 w-14 rounded-full bg-chalk/35" />
        </div>
      ) : (
        <div />
      )}
      <div className="flex gap-4">
        {layout.buttons.map((action) => (
          <button
            key={action}
            type="button"
            data-testid={`touch-${action}`}
            aria-label={action}
            className="pointer-events-auto bg-chalk/25 text-chalk active:bg-chalk/45 relative h-20 w-20 touch-none overflow-hidden rounded-full text-sm font-bold"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              state[action] = true;
              // 누른 순간의 시각 (10초세기처럼 프레임과 상관없는 시각이 필요한 게임용). 읽기 전에 또 누르면 처음 것
              if (action === "action1" && state.action1At === null) state.action1At = e.timeStamp;
            }}
            onPointerUp={() => {
              state[action] = false;
            }}
            onPointerCancel={() => {
              state[action] = false;
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span
              ref={(el) => {
                gauges.current[action] = el;
              }}
              data-testid={`touch-${action}-cooldown`}
              aria-hidden
              className="absolute inset-0 rounded-full"
            />
            <span className="relative">{action === "action1" ? "A" : "B"}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
