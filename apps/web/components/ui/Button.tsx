"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

// 공용 버튼 (SPEC Q50). 로고의 부푼 3D를 단단한 오프셋 그림자로 옮기고, 누르면 그림자만큼 내려앉는다.
// 색은 globals.css의 토큰만 쓴다 (packages/shared/palette.ts 기준)

type Tone = "primary" | "plain" | "danger";

const TONE: Record<Tone, string> = {
  primary: "bg-gold text-ink shadow-[0_4px_0_var(--color-gold-deep)]",
  plain: "bg-ground-up text-chalk shadow-[0_4px_0_var(--color-ink)]",
  danger: "bg-coral text-ink shadow-[0_4px_0_var(--color-coral-deep)]",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: Tone;
  /** 화면 아래에 꽉 차는 주 동작 */
  block?: boolean;
  children: ReactNode;
}

export function Button({
  tone = "plain",
  block = false,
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
        "border-ink min-h-11 rounded-full border-[3px] px-5 py-2.5 font-bold",
        "transition-[translate,box-shadow] duration-75",
        "focus-visible:outline-gold focus-visible:outline-2 focus-visible:outline-offset-2",
        disabled
          ? "bg-ground-up text-chalk-faint border-ground-deep shadow-[0_4px_0_var(--color-ground-deep)]"
          : `${TONE[tone]} active:translate-y-1 active:shadow-none`,
        block ? "w-full text-lg" : "",
        className,
      ].join(" ")}
      {...rest}
    >
      {children}
    </button>
  );
}
