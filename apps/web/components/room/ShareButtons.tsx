"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { ShareRow } from "../../lib/shareCard";
import { buildShareCard, shareCardImage, shareText } from "../../lib/shareCard";
import { Button } from "../ui/Button";

// 결과 공유 (M3-7). 이미지는 공유 시트가 있으면 그쪽으로, 없으면 파일로 저장한다.
// 글은 순위와 방 링크를 함께 복사해 받는 사람이 바로 들어올 수 있게 한다

export function ShareButtons({
  title,
  rows,
  rounds,
  code,
}: {
  title: string;
  rows: ShareRow[];
  rounds: number;
  code: string;
}) {
  const t = useTranslations("share");
  const [done, setDone] = useState<"image" | "text" | null>(null);

  const card = () =>
    buildShareCard({
      title,
      subtitle: t("subtitle", { rounds }),
      rows,
      code,
      origin: window.location.origin,
    });

  const flash = (what: "image" | "text") => {
    setDone(what);
    setTimeout(() => setDone((d) => (d === what ? null : d)), 2000);
  };

  async function saveImage() {
    const result = await shareCardImage(card());
    if (result !== "failed") flash("image");
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(shareText(card()));
      flash("text");
    } catch {
      // 클립보드를 쓸 수 없는 환경 (권한 없음 등). 조용히 넘어간다
    }
  }

  return (
    <div className="flex gap-2" data-testid="share">
      <Button
        className="flex-1"
        data-testid="share-image"
        onClick={() => void saveImage()}
        disabled={rows.length === 0}
      >
        {done === "image" ? t("imageDone") : t("image")}
      </Button>
      <Button
        className="flex-1"
        data-testid="share-text"
        onClick={() => void copyText()}
        disabled={rows.length === 0}
      >
        {done === "text" ? t("textDone") : t("text")}
      </Button>
    </div>
  );
}
