"use client";

import type { InputHTMLAttributes } from "react";

// 공용 입력칸 (SPEC Q50, M5-27). 버튼이 떠 있는 면이라면 입력칸은 눌려 들어간 홈이다 —
// 공용 Button과 같은 문법이고 방향만 반대다 (안쪽 그림자).
// 먹색 테두리는 쓰지 않는다: 어두운 바탕에서 대비 1.48이라 경계가 보이지 않았다 (M5-25).

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** 로비 링크 칸처럼 줄 안에 끼는 작은 입력칸 */
  small?: boolean;
}

export function Input({ small = false, className = "", ...rest }: InputProps) {
  return (
    <input
      className={[
        "bg-ground-deep text-chalk rounded-2xl",
        "shadow-[inset_0_2px_6px_rgba(0,0,0,0.5)]",
        "placeholder:text-chalk-faint",
        "focus-visible:outline-gold focus-visible:outline-2 focus-visible:outline-offset-2",
        small ? "px-3 py-2 text-sm" : "min-h-11 px-4 py-3",
        className,
      ].join(" ")}
      {...rest}
    />
  );
}
