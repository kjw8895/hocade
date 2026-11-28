"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

// 공용 버튼 (SPEC Q50, M5-25에서 Soft Clay로 확정).
// 테두리 대신 안쪽 하이라이트와 아래 그늘로 입체를 만든다 — 어두운 바탕(#262a3a)에서는
// 먹색 테두리가 대비 1.17로 묻혀 외곽선이 제 일을 하지 못했다.
// 색은 globals.css의 토큰만 쓴다 (packages/shared/palette.ts 기준).
//
// Tailwind는 소스에서 클래스 문자열을 그대로 찾으므로 그림자는 **완성된 리터럴**이어야 한다.
// 템플릿 리터럴로 조립하면(`shadow-[...${color}]`) 추출되지 않아 그림자가 통째로 빠진다.

type Tone = "primary" | "plain" | "danger";

const TONE: Record<Tone, string> = {
  primary:
    "bg-gold text-ink shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.6),inset_0_-4px_0_var(--color-gold-deep)]",
  plain:
    "bg-ground-up text-chalk shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.18),inset_0_-4px_0_rgba(0,0,0,0.35)]",
  danger:
    "bg-coral text-ink shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.5),inset_0_-4px_0_var(--color-coral-deep)]",
};

/** 못 누르는 버튼은 떠 있지 않고 눌려 들어간 홈처럼 보인다 */
const DISABLED = "bg-ground-deep text-chalk-faint shadow-[inset_0_2px_6px_rgba(0,0,0,0.5)]";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  /** 화면 아래에 꽉 차는 주 동작 */
  block?: boolean;
  /** 로비 설정처럼 줄 안에 끼는 작은 버튼 */
  small?: boolean;
  children: ReactNode;
}

export function Button({
  tone = "plain",
  block = false,
  small = false,
  className = "",
  disabled,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={[
        // 터치 목표 44px 이상
        "min-h-11 rounded-3xl font-bold",
        small ? "px-4 py-2 text-sm" : "px-5 py-2.5",
        "transition-transform duration-75",
        "focus-visible:outline-gold focus-visible:outline-2 focus-visible:outline-offset-2",
        disabled ? DISABLED : `${TONE[tone]} active:scale-95`,
        block ? "w-full text-lg" : "",
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  children: ReactNode;
}

/** 이모지 반응처럼 동그란 아이콘 버튼. 터치 목표 44px (Material 48dp·HIG 44pt 기준) */
export function IconButton({ className = "", children, ...rest }: IconButtonProps) {
  return (
    <button
      type="button"
      className={[
        "bg-chalk text-ink flex size-11 items-center justify-center rounded-full text-xl",
        "shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_2px_0_rgba(255,255,255,0.9),inset_0_-4px_0_rgba(0,0,0,0.2)]",
        "transition-transform duration-75 active:scale-90",
        "focus-visible:outline-gold focus-visible:outline-2 focus-visible:outline-offset-2",
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
}
