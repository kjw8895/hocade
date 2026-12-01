"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { setSoundEnabled, soundEnabled } from "../../lib/sound";

/**
 * 효과음 켜고 끄기 (SPEC M10-5). 로비·경기 화면 위쪽에 둔다. 고른 값은 브라우저에 남아 다음 방에도 이어진다.
 * 버튼 이름은 누르면 일어날 일("효과음 끄기")이다
 */
export function SoundToggle({ className = "" }: { className?: string }) {
  const t = useTranslations("sound");
  // 빌드 HTML에는 저장값이 없으므로 붙은 뒤에 읽는다 (그 전에는 기본값 켜짐으로 그린다)
  const [on, setOn] = useState(true);
  useEffect(() => setOn(soundEnabled()), []);

  return (
    <button
      type="button"
      className={`bg-ground-up border-ink flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-base ${className}`}
      aria-label={on ? t("off") : t("on")}
      data-testid="sound-toggle"
      data-sound={on ? "on" : "off"}
      onClick={() => {
        setSoundEnabled(!on);
        setOn(!on);
      }}
    >
      <span aria-hidden>{on ? "🔊" : "🔇"}</span>
    </button>
  );
}
