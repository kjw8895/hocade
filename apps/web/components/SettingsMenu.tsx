"use client";

import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import { useContext, useEffect, useId, useState, useSyncExternalStore } from "react";
import { LOCALES, rememberLocale, type Locale } from "../lib/i18n/locale";
import {
  levelOf,
  MUSIC_CHANNEL,
  onChannelChange,
  setLevel,
  setMuted,
  SOUND_CHANNEL,
  type AudioChannel,
} from "../lib/volume";
import { LocaleSetterContext } from "./ClientIntlProvider";

/**
 * 설정 (SPEC M10-25): 위쪽 ⚙️ 버튼과 창. 언어, 효과음·배경음악의 음소거와 음량.
 * 홈·로비·경기 화면 위쪽에 둔다. 경기 화면은 게임 캔버스 글이 바로 바뀌지 않으므로 언어 항목을 뺀다(language=false).
 * 고른 값은 브라우저에 남아 다음 방에도 이어진다 (lib/volume.ts, lib/i18n/locale.ts)
 */
export function SettingsMenu({
  className = "",
  language = true,
}: {
  className?: string;
  language?: boolean;
}) {
  const t = useTranslations("settings");
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`bg-ground-up border-ink flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-base ${className}`}
        aria-label={t("open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="settings"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden>⚙️</span>
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="bg-ground border-ink flex w-full max-w-xs flex-col gap-5 rounded-3xl border-2 p-5 text-left"
            data-testid="settings-panel"
          >
            <header className="flex items-center justify-between">
              <h2 id={titleId} className="text-lg font-bold">
                {t("title")}
              </h2>
              <button
                type="button"
                className="text-chalk-dim px-2 text-xl leading-none"
                aria-label={t("close")}
                data-testid="settings-close"
                onClick={() => setOpen(false)}
              >
                ×
              </button>
            </header>
            {language && <LanguageRow />}
            <VolumeRow channel={SOUND_CHANNEL} icon="🔊" />
            <VolumeRow channel={MUSIC_CHANNEL} icon="🎵" />
          </section>
        </div>
      )}
    </>
  );
}

/**
 * 언어. 주소에 lang이 있는 페이지(/ko, /en)는 다른 언어 주소로 옮기고,
 * 언어 없는 화면(방 /K7QM)은 그 자리에서 바꾼다 (방 연결을 끊지 않는다)
 */
function LanguageRow() {
  const t = useTranslations();
  const active = useLocale();
  const setLocale = useContext(LocaleSetterContext);
  const router = useRouter();
  const pathname = usePathname();

  const pick = (locale: Locale) => {
    if (locale === active) return;
    if (setLocale) {
      setLocale(locale);
      return;
    }
    rememberLocale(locale);
    const rest = pathname.split("/").slice(2).join("/");
    router.push(rest ? `/${locale}/${rest}` : `/${locale}`);
  };

  return (
    <div className="flex flex-col gap-2" role="group" aria-label={t("language.label")}>
      <span className="text-chalk-dim text-sm">{t("language.label")}</span>
      <div className="flex gap-2">
        {LOCALES.map((locale) => (
          <button
            key={locale}
            type="button"
            lang={locale}
            aria-pressed={locale === active}
            data-locale={locale}
            className={`flex-1 rounded-full border-2 px-3 py-1.5 text-sm font-bold ${
              locale === active ? "bg-gold text-ink border-ink" : "bg-ground-up border-transparent"
            }`}
            onClick={() => pick(locale)}
          >
            {t(`language.${locale}`)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 저장된 막대 값(0~1)을 읽는다. 빌드 HTML에는 저장값이 없으므로 그때는 기본 음량으로 그린다 */
function useLevel(channel: AudioChannel): number {
  return useSyncExternalStore(
    onChannelChange,
    () => levelOf(channel),
    () => channel.defaultVolume,
  );
}

/** 음소거 버튼 + 음량 막대. 음소거면 막대가 0, 막대를 0으로 내리면 음소거 */
function VolumeRow({ channel, icon }: { channel: AudioChannel; icon: string }) {
  const t = useTranslations("settings");
  const level = useLevel(channel);
  const muted = level === 0;
  const name = t(channel.id);
  const percent = Math.round(level * 100);

  return (
    <div className="flex flex-col gap-2" data-channel={channel.id}>
      <span className="text-chalk-dim text-sm">{name}</span>
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="bg-ground-up border-ink flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-base"
          aria-label={muted ? t("unmute", { name }) : t("mute", { name })}
          aria-pressed={muted}
          data-testid={`mute-${channel.id}`}
          onClick={() => setMuted(channel, !muted)}
        >
          <span aria-hidden>{muted ? "🔇" : icon}</span>
        </button>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={percent}
          aria-label={t("volume", { name })}
          aria-valuetext={`${percent}%`}
          className="accent-gold min-w-0 flex-1"
          data-testid={`volume-${channel.id}`}
          onChange={(e) => setLevel(channel, Number(e.target.value) / 100)}
        />
        <span className="w-9 text-right text-sm tabular-nums" aria-hidden>
          {percent}
        </span>
      </div>
    </div>
  );
}
