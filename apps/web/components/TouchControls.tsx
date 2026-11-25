"use client";

import type { InputAction } from "@hocade/shared";
import { useRef } from "react";
import { joystickVector, touchLayout, type TouchState } from "../lib/input/touch";

const RADIUS = 48;

export interface TouchControlsProps {
  actions: readonly InputAction[];
  /** 갱신할 상태 객체. 프레임마다 바뀌므로 React state가 아니라 이 객체를 직접 바꾼다 */
  state: TouchState;
}

/**
 * 가상 조이스틱(왼쪽 아래)과 버튼(오른쪽 아래)을 화면 위에 겹쳐 그린다.
 * 매니페스트 input.actions에 선언된 것만 배치한다. 보이는 조건(터치 기기)은 부모가 정한다.
 */
export function TouchControls({ actions, state }: TouchControlsProps) {
  const layout = touchLayout(actions);
  const knob = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);

  const setKnob = (x: number, y: number) => {
    if (knob.current) knob.current.style.transform = `translate(${x * RADIUS}px, ${y * RADIUS}px)`;
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 flex select-none items-end justify-between p-6">
      {layout.joystick ? (
        <div
          data-testid="touch-joystick"
          className="pointer-events-auto relative flex h-32 w-32 touch-none items-center justify-center rounded-full bg-slate-900/15"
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
          <div ref={knob} className="h-14 w-14 rounded-full bg-slate-900/50" />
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
            className="pointer-events-auto h-20 w-20 touch-none rounded-full bg-slate-900/40 text-sm font-bold text-white active:bg-slate-900/70"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              state[action] = true;
            }}
            onPointerUp={() => {
              state[action] = false;
            }}
            onPointerCancel={() => {
              state[action] = false;
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            {action === "action1" ? "A" : "B"}
          </button>
        ))}
      </div>
    </div>
  );
}
