"use client";

import type { GameManifest, InputAction } from "@hocade/shared";
import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import {
  joystickMag,
  joystickVector,
  RUN_AT,
  RUN_OFF,
  touchLayout,
  type TouchState,
} from "../lib/input/touch";

/** 조이스틱을 이만큼 밀면 걷기 최고속. 더 밀면(RUN_AT) 달리기 (SPEC Q64) */
const RADIUS = 40;
/** 쿨타임 동안 버튼을 덮는 어두운 부채꼴 (남은 비율만큼, 12시부터 시계 방향으로 줄어든다) */
/** 쿨타임 음영. globals.css의 --color-ink(#1b1e2a)와 같은 색 (SPEC Q50) */
const SHADE = "rgba(27, 30, 42, 0.6)";

/*
 * 무대 밝기별 조작부 색 (M5-25, SCENE_UI.overlay와 같은 값).
 * Tailwind는 소스에서 클래스 문자열을 그대로 찾으므로 **완성된 리터럴**이어야 한다 —
 * 템플릿 리터럴로 조립하면(`shadow-[...${color}]`) 추출되지 않아 그림자가 통째로 빠진다.
 */
const CLAY_LIGHT =
  "shadow-[0_6px_14px_rgba(0,0,0,0.35),inset_0_2px_0_rgba(255,255,255,0.95),inset_0_-4px_0_rgba(0,0,0,0.18)]";
const CLAY_DARK =
  "shadow-[0_6px_14px_rgba(0,0,0,0.35),inset_0_2px_0_rgba(255,255,255,0.3),inset_0_-4px_0_rgba(0,0,0,0.4)]";

const SKIN = {
  light: {
    ring: "bg-well-light shadow-[inset_0_3px_8px_rgba(0,0,0,0.22)]",
    knob: `bg-pad-light ${CLAY_LIGHT}`,
    pad: `bg-pad-light text-key ${CLAY_LIGHT}`,
  },
  dark: {
    ring: "bg-well-dark shadow-[inset_0_3px_8px_rgba(0,0,0,0.6)]",
    knob: `bg-pad-dark ${CLAY_DARK}`,
    pad: `bg-pad-dark text-chalk ${CLAY_DARK}`,
  },
} as const;

export interface TouchControlsProps {
  actions: readonly InputAction[];
  /** 무대 밝기 (manifest.stage). 조작부가 무대에 녹아들도록 색을 고른다 */
  stage: GameManifest["stage"];
  /** 갱신할 상태 객체. 프레임마다 바뀌므로 React state가 아니라 이 객체를 직접 바꾼다 */
  state: TouchState;
  /** false면 action1·action2 버튼을 그리지 않는다 (manifest.input.touchButtons: false) */
  buttons?: boolean;
  /**
   * 버튼이 하는 일의 이름 (게임 i18n `touch.action1` 등, `lib/lobby.ts` touchLabels). 스크린리더가 읽는다.
   * 없는 버튼은 "A 버튼"처럼 일반 이름. 화면 글자는 늘 A·B다 — 게임 안내가 "A 버튼"으로 부른다 (SPEC M5-23)
   */
  labels?: Partial<Record<"action1" | "action2", string>>;
  /**
   * true면 버튼을 화면 아래 가운데에 크게(지름 144px) 그린다 (manifest.input.touchButton: "center", 연타 게임).
   * 조이스틱이 있으면 무시한다 (조이스틱이 왼쪽 아래를 쓴다)
   */
  center?: boolean;
}

/**
 * 가상 조이스틱(왼쪽 아래)과 버튼(오른쪽 아래)을 화면 위에 겹쳐 그린다.
 * 매니페스트 input.actions에 선언된 것만 배치한다. 보이는 조건(터치 기기)은 부모가 정한다.
 * 버튼 쿨타임(state.cooldown)은 프레임마다 읽어 DOM 스타일로 직접 그린다 (React state를 거치지 않는다).
 *
 * 색은 무대 밝기(manifest.stage)에 맞춘 불투명 톤이다 (SCENE_UI.overlay, M5-25). 반투명을 쓰면
 * 밝은 무대(10초세기)에서 글자가 묻히고(M5-22), 어두운 조작부를 크림 무대에 올리면 구멍처럼 뚫려 보인다.
 */
export function TouchControls({
  actions,
  stage,
  state,
  buttons = true,
  labels = {},
  center = false,
}: TouchControlsProps) {
  const t = useTranslations("match");
  const layout = touchLayout(actions, buttons);
  /** 가운데 큰 버튼 (달리기). 조이스틱이 있는 게임에는 쓰지 않는다 */
  const big = center && !layout.joystick;
  const skin = SKIN[stage];
  const ring = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const gauges = useRef<Partial<Record<"action1" | "action2", HTMLSpanElement | null>>>({});
  /** 버튼마다 지금 누르고 있는 터치(손가락 번호)와 마우스·펜 */
  const heldTouches = useRef({ action1: new Set<number>(), action2: new Set<number>() });
  const heldPointer = useRef({ action1: false, action2: false });
  /** 그려진 버튼 목록이 바뀌면 터치 막기를 다시 건다 */
  const buttonKey = layout.buttons.join();
  const buttonEls = useRef<Partial<Record<"action1" | "action2", HTMLButtonElement | null>>>({});

  /**
   * 버튼 누름. 터치는 포인터 이벤트가 아니라 터치 이벤트로 받는다: iOS(WebKit)는 다른 손가락으로 조이스틱을
   * 움직이는 중에 닿은 두 번째 손가락의 pointerdown을 보내지 않을 때가 있다 (touchstart는 온다, SPEC M5-53 실기기 진단).
   * 눌림 표시도 CSS :active 대신 직접 켠다 — iOS는 두 번째 손가락에 :active를 걸지 않는다
   */
  const press = (action: "action1" | "action2", el: HTMLElement, at: number) => {
    state[action] = true;
    // 다음 읽기 전에 떼도 한 번은 눌린 것으로 읽힌다 (빠른 탭이 씹히지 않게)
    state.tapped[action] = true;
    // 누른 순간의 시각 (10초세기처럼 프레임과 상관없는 시각이 필요한 게임용). 읽기 전에 또 누르면 처음 것
    if (action === "action1" && state.action1At === null) state.action1At = at;
    el.dataset.pressed = "true";
  };
  /** 그 버튼을 누르던 손가락·마우스가 모두 떨어졌을 때만 뗀다 */
  const letGo = (action: "action1" | "action2", el: HTMLElement) => {
    if (heldTouches.current[action].size > 0 || heldPointer.current[action]) return;
    state[action] = false;
    el.dataset.pressed = "false";
  };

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

  /*
   * 조이스틱·버튼에서 시작한 터치는 브라우저 기본 동작을 막는다 (SPEC M5-79). iOS는 user-select·touch-action을 꺼도
   * 손가락을 멈춘 채 오래 누르면 확대경(loupe)을 띄웠다. React의 onTouchStart는 passive라 preventDefault가 듣지 않으므로
   * 직접 건다. 포인터 이벤트는 터치 이벤트보다 먼저 오므로 조이스틱(포인터)과 버튼(터치) 입력은 그대로 들어온다
   */
  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    const all: (HTMLElement | null | undefined)[] = [
      ring.current,
      buttonEls.current.action1,
      buttonEls.current.action2,
    ];
    const els = all.filter((el): el is HTMLElement => el != null);
    for (const el of els) el.addEventListener("touchstart", block, { passive: false });
    return () => {
      for (const el of els) el.removeEventListener("touchstart", block);
    };
  }, [layout.joystick, buttonKey]);

  /** 달리는 중에는 노브를 달리기 경계까지 밀어내고 링을 밝혀 지금 달린다는 걸 보여 준다 */
  const setKnob = (x: number, y: number, run: boolean) => {
    const r = run ? RADIUS * RUN_AT : RADIUS;
    if (knob.current) knob.current.style.transform = `translate(${x * r}px, ${y * r}px)`;
    if (ring.current) ring.current.dataset.run = String(run);
  };

  /** 조이스틱을 누르거나 끄는 동안: 이동 벡터와 달리기(히스테리시스)를 함께 갱신한다 */
  const drag = (point: { x: number; y: number }) => {
    const o = origin.current;
    if (!o) return;
    state.move = joystickVector(o, point, RADIUS);
    if (layout.run) {
      // 켜짐(RUN_AT)과 꺼짐(RUN_OFF)을 벌려 경계에서 깜빡이지 않게 한다
      const mag = joystickMag(o, point, RADIUS);
      state.run = mag >= (state.run ? RUN_OFF : RUN_AT);
    }
    setKnob(state.move.x, state.move.y, state.run);
  };

  const release = () => {
    origin.current = null;
    state.move = { x: 0, y: 0 };
    state.run = false;
    setKnob(0, 0, false);
  };

  // 주 입력이 터치인 기기에서만 보인다 (SPEC M10-28). 게임 안내의 키보드·터치 문구(GameStage hud.touch)와 같은
  // 기준이다. CSS로 가려 정적 HTML이 처음 그려질 때부터 맞고, 숨겨도 요소는 남아 입력 상태는 그대로다.
  // 여백은 iPhone 홈 인디케이터·가로 노치(env(safe-area-inset-*))만큼 넓힌다. 루트 레이아웃의
  // viewport-fit=cover가 있어야 값이 0이 아니게 된다 (SPEC M5-23)
  return (
    <div
      data-testid="touch-controls"
      className={`pointer-events-none fixed inset-x-0 bottom-0 hidden select-none items-end ${big ? "justify-center" : "justify-between"} pt-6 pr-[max(1.5rem,env(safe-area-inset-right))] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[max(1.5rem,env(safe-area-inset-left))] [@media(pointer:coarse)]:flex`}
    >
      {layout.joystick ? (
        <div
          ref={ring}
          data-testid="touch-joystick"
          data-run="false"
          className={`pointer-events-auto ${skin.ring} data-[run=true]:ring-gold relative flex h-32 w-32 touch-none items-center justify-center rounded-full data-[run=true]:ring-4`}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId };
            e.currentTarget.setPointerCapture(e.pointerId);
            drag({ x: e.clientX, y: e.clientY });
          }}
          onPointerMove={(e) => {
            if (origin.current?.id !== e.pointerId) return;
            drag({ x: e.clientX, y: e.clientY });
          }}
          onPointerUp={(e) => {
            if (origin.current?.id !== e.pointerId) return;
            release();
          }}
          onPointerCancel={release}
        >
          <div ref={knob} className={`${skin.knob} h-14 w-14 rounded-full`} />
        </div>
      ) : big ? null : (
        <div />
      )}
      <div className="flex gap-4">
        {layout.buttons.map((action) => (
          <button
            key={action}
            ref={(el) => {
              buttonEls.current[action] = el;
            }}
            type="button"
            data-testid={`touch-${action}`}
            aria-label={labels[action] ?? t(action === "action1" ? "touchA" : "touchB")}
            className={`pointer-events-auto ${skin.pad} relative ${big ? "h-36 w-36 text-2xl" : "h-20 w-20 text-sm"} touch-none overflow-hidden rounded-full font-bold transition-transform duration-75 data-[pressed=true]:scale-95`}
            data-pressed="false"
            onTouchStart={(e) => {
              for (const t of Array.from(e.changedTouches))
                heldTouches.current[action].add(t.identifier);
              press(action, e.currentTarget, e.timeStamp);
            }}
            onTouchEnd={(e) => {
              for (const t of Array.from(e.changedTouches))
                heldTouches.current[action].delete(t.identifier);
              letGo(action, e.currentTarget);
            }}
            onTouchCancel={(e) => {
              for (const t of Array.from(e.changedTouches))
                heldTouches.current[action].delete(t.identifier);
              letGo(action, e.currentTarget);
            }}
            // 포인터 이벤트는 마우스·펜만. 터치는 위 터치 이벤트로 받는다 (같은 누름을 두 번 처리하지 않게)
            onPointerDown={(e) => {
              if (e.pointerType === "touch") return;
              e.currentTarget.setPointerCapture(e.pointerId);
              heldPointer.current[action] = true;
              press(action, e.currentTarget, e.timeStamp);
            }}
            onPointerUp={(e) => {
              if (e.pointerType === "touch") return;
              heldPointer.current[action] = false;
              letGo(action, e.currentTarget);
            }}
            onPointerCancel={(e) => {
              if (e.pointerType === "touch") return;
              heldPointer.current[action] = false;
              letGo(action, e.currentTarget);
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
