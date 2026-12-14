"use client";

import { NICKNAME_MAX_LENGTH, type NicknameCheck } from "@hocade/shared";
import { useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent } from "react";
import { initialNickname, saveNickname } from "../../lib/nickname";
import { Button } from "../ui/Button";
import { Input } from "../ui/Input";

type Reason = Extract<NicknameCheck, { ok: false }>["reason"];

/** 저장된 닉네임(없으면 무작위)을 채워 두고, 규칙에 맞으면 저장한 뒤 넘긴다 (SPEC Q29·Q36) */
export function NicknameForm({
  onSubmit,
  onCancel,
  label,
  submitLabel,
}: {
  onSubmit: (nickname: string) => void;
  /** 있으면 입장 버튼 아래에 "취소" 버튼을 그린다 (방 입장 화면, SPEC M5-98) */
  onCancel?: () => void;
  /** 입력 칸 이름. 없으면 "닉네임" */
  label?: string;
  /** 버튼 글. 없으면 "입장" (오늘의 도전은 "기록 도전 시작", SPEC M10-9) */
  submitLabel?: string;
}) {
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
        {label ?? t("label")}
      </label>
      <Input
        id="nickname"
        className="text-center text-xl"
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
      <Button type="submit" tone="primary" block>
        {submitLabel ?? t("submit")}
      </Button>
      {onCancel && (
        <Button tone="plain" block onClick={onCancel}>
          {t("cancel")}
        </Button>
      )}
    </form>
  );
}
