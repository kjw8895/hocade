"use client";

import type { InputAction } from "@hocade/shared";
import { useEffect, useRef, useState } from "react";
import { DevTouchLog, type DevLogHandle } from "../../../../components/DevTouchLog";
import { TouchControls } from "../../../../components/TouchControls";
import { clearTouchEdges, createTouchState, touchToInput } from "../../../../lib/input/touch";

// M1-5 데모: 매니페스트 input.actions에 맞춰 조이스틱·버튼이 배치되고, 조작이 표준 입력으로 바뀐다
// M5-53 진단: 조작부 포인터·터치 이벤트와 프레임마다 읽힌 action1을 시간순으로 기록한다 (DevTouchLog)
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
  const log = useRef<DevLogHandle | null>(null);

  useEffect(() => {
    let raf = 0;
    let wasA = false;
    const tick = () => {
      // 누른 시각·짧은 탭은 에지라 createGameInput처럼 읽고 비운다. 시각은 매번 달라 화면에서는 뺀다
      const input = touchToInput(state, actions);
      delete input.action1At;
      clearTouchEdges(state);
      if (out.current) out.current.textContent = JSON.stringify(input);
      // 게임이 읽는 값: action1이 바뀐 프레임만 적는다
      const a = input.action1 === true;
      if (a !== wasA) log.current?.write(`  [프레임 읽기] action1=${a}`);
      wasA = a;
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
      <DevTouchLog handle={log} />
      <TouchControls actions={actions} stage="dark" state={state} />
    </>
  );
}
