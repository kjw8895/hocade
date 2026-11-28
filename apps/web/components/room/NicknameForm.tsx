"use client";

import { NICKNAME_MAX_LENGTH, type NicknameCheck } from "@hocade/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent } from "react";
import { initialNickname, saveNickname } from "../../lib/nickname";

type Reason = Extract<NicknameCheck, { ok: false }>["reason"];

/** 저장된 닉네임(없으면 무작위)을 채워 두고, 규칙에 맞으면 저장한 뒤 넘긴다 (SPEC Q29·Q36) */
export function NicknameForm({ onSubmit }: { onSubmit: (nickname: string) => void }) {
  const t = useTranslations("nickname");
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
      <label className="text-chalk-dim text-sm" htmlFor="nickname">
        {t("label")}
      </label>
      <input
        id="nickname"
        className="bg-ground-up border-ink text-chalk rounded-xl border-2 px-4 py-3 text-center text-xl"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
      />
      {error && (
        <p className="text-sm text-coral" role="alert">
          {t(error, { max: NICKNAME_MAX_LENGTH })}
        </p>
      )}
      <button
        type="submit"
        className="bg-gold text-ink border-ink min-h-11 rounded-full border-[3px] py-3.5 text-lg font-bold shadow-[0_4px_0_var(--color-gold-deep)] active:translate-y-1 active:shadow-none"
      >
        {t("submit")}
      </button>
    </form>
  );
}
