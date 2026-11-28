"use client";

import type { InputAction } from "@hocade/shared";
import { useEffect, useRef } from "react";
import { createKeyboardInput } from "../../../../lib/input/keyboard";

const ACTIONS: InputAction[] = ["move", "action1", "action2", "number"];

// M1-4 데모: 키 입력이 표준 액션으로 바뀌는 것을 표시한다.
// 프레임마다 바뀌는 값이라 React state가 아니라 DOM에 직접 쓴다 (ARCHITECTURE §11.2)
export default function InputDemoPage() {
  const out = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const keyboard = createKeyboardInput(ACTIONS);
    let raf = 0;
    const tick = () => {
      if (out.current) out.current.textContent = JSON.stringify(keyboard.read());
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      keyboard.dispose();
    };
  }, []);

  return (
    <>
      <h1 className="mb-4 text-xl font-bold">입력 데모</h1>
      <p className="mb-2 text-sm text-slate-600">
        방향키·WASD = move, Space·J = action1, K·Shift = action2, 숫자 = number
      </p>
      <pre
        data-testid="input-state"
        ref={out}
        className="rounded bg-slate-900 p-4 text-slate-100"
      />
    </>
  );
}
