"use client";

import { useTranslations } from "next-intl";
import { useMemo } from "react";
import type { ValueText } from "../resultText";

/** 결과 값 글의 단위 문구 (messages의 value 묶음) */
export function useValueText(): ValueText {
  const t = useTranslations("value");
  return useMemo(
    () => ({
      points: (value) => t("points", { value }),
      seconds: (value) => t("seconds", { value }),
      labeled: (label, value) => t("labeled", { label, value }),
      noRecord: () => t("noRecord"),
      eliminated: () => t("eliminated"),
    }),
    [t],
  );
}
