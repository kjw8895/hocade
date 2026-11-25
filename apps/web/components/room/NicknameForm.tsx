"use client";

import { NICKNAME_MAX_LENGTH, type NicknameCheck } from "@hocade/shared";
import { useEffect, useState, type FormEvent } from "react";
import { initialNickname, saveNickname } from "../../lib/nickname";

type Reason = Extract<NicknameCheck, { ok: false }>["reason"];

const REASONS: Record<Reason, string> = {
  empty: "닉네임을 입력해 주세요.",
  tooLong: `${NICKNAME_MAX_LENGTH}자 이하로 입력해 주세요.`,
  invalidChars: "쓸 수 없는 문자가 있어요.",
  banned: "다른 닉네임을 써 주세요.",
};

/** 저장된 닉네임(없으면 무작위)을 채워 두고, 규칙에 맞으면 저장한 뒤 넘긴다 (SPEC Q29·Q36) */
export function NicknameForm({ onSubmit }: { onSubmit: (nickname: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<Reason | null>(null);

  useEffect(() => {
    setValue(initialNickname().nickname); // localStorage·navigator는 브라우저에서만
  }, []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const check = saveNickname(value);
    if (!check.ok) {
      setError(check.reason);
      return;
    }
    onSubmit(check.nickname);
  }

  return (
    <form className="flex w-full flex-col gap-3" onSubmit={submit}>
      <label className="text-sm text-slate-600" htmlFor="nickname">
        닉네임
      </label>
      <input
        id="nickname"
        className="rounded-xl border border-slate-300 px-4 py-3 text-center text-xl"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
      />
      {error && (
        <p className="text-sm text-red-600" role="alert">
          {REASONS[error]}
        </p>
      )}
      <button type="submit" className="rounded-xl bg-slate-900 py-4 text-lg font-bold text-white">
        입장
      </button>
    </form>
  );
}
