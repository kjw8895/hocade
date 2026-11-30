"use client";

import type { InputAction } from "@hocade/shared";
import { useEffect, useRef, useState } from "react";
import { TouchControls } from "../../../../components/TouchControls";
import { createTouchState, touchToInput } from "../../../../lib/input/touch";

// M1-5 데모: 매니페스트 input.actions에 맞춰 조이스틱·버튼이 배치되고, 조작이 표준 입력으로 바뀐다
const PRESETS: Record<string, InputAction[]> = {
  "move + action1 + action2": ["move", "action1", "action2"],
  "move + action1": ["move", "action1"],
  // 실시간 대결(B형)이 쓰는 조합. run은 버튼이 아니라 조이스틱을 바깥까지 밀면 켜진다 (M4-17)
  "move + action1 + run": ["move", "action1", "run"],
  number만: ["number"],
};

export default function TouchDemoPage() {
  const [preset, setPreset] = useState("move + action1 + action2");
  const actions = PRESETS[preset]!;
  const state = useRef(createTouchState()).current;
  const out = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      // 누른 시각(action1At)은 에지라 createGameInput처럼 읽고 비운다. 시각은 매번 달라 화면에서는 뺀다
      const input = touchToInput(state, actions);
      delete input.action1At;
      state.action1At = null;
      if (out.current) out.current.textContent = JSON.stringify(input);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [state, actions]);

  return (
    <>
      <h1 className="mb-4 text-xl font-bold">터치 입력 데모</h1>
      <div className="mb-4 flex flex-wrap gap-2">
        {Object.keys(PRESETS).map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => setPreset(name)}
            className={`rounded px-2 py-1 text-sm ${name === preset ? "bg-slate-900 text-white" : "bg-slate-200"}`}
          >
            {name}
          </button>
        ))}
      </div>
      <pre
        data-testid="input-state"
        ref={out}
        className="rounded bg-slate-900 p-4 text-slate-100"
      />
      <TouchControls actions={actions} stage="dark" state={state} />
    </>
  );
}
