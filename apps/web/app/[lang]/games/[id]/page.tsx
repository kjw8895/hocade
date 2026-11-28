import { texts } from "@hocade/games";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer } from "../../../../components/Footer";
import { gameFacts, manifestOf, publicGameIds } from "../../../../lib/gameInfo";
import type { Locale } from "../../../../lib/i18n/locale";
import sizes from "../../../../public/games/sizes.json";

// 게임 한 종의 소개 (M6-4). 글은 i18n/messages의 gameAbout, 값(인원·시간·난이도)은 매니페스트에서 온다.
// 정적 내보내기라 언어 × 게임 수만큼 HTML이 빌드 때 만들어진다

export function generateStaticParams() {
  return publicGameIds().map((id) => ({ id }));
}

export const dynamicParams = false;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}): Promise<Metadata> {
  const { lang, id } = await params;
  const manifest = manifestOf(id);
  if (!manifest) return {};
  const about = await getTranslations({ locale: lang, namespace: "gameAbout" });
  const name = texts[id as keyof typeof texts][lang as Locale].name;
  return {
    title: `${name} · hocade`,
    description: about(`${id}.summary`),
    alternates: {
      languages: {
        ko: `/ko/games/${id}`,
        en: `/en/games/${id}`,
        "x-default": `/en/games/${id}`,
      },
    },
    openGraph: { title: name, description: about(`${id}.summary`), images: [`/games/${id}.png`] },
  };
}

export default async function GamePage({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  setRequestLocale(lang);
  const manifest = manifestOf(id);
  if (!manifest || !publicGameIds().includes(id)) notFound();

  const t = await getTranslations("games");
  const about = await getTranslations("gameAbout");
  const tDifficulty = await getTranslations("difficulty");
  const text = texts[id as keyof typeof texts][lang as Locale];
  const facts = gameFacts(manifest);
  const [w, h] = sizes[id as keyof typeof sizes];
  const rules = about.raw(`${id}.rules`) as string[];
  const difficulties =
    facts.difficulties.length > 1
      ? facts.difficulties.map((d) => tDifficulty(d)).join(" · ")
      : null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-6 p-6" data-game-page={id}>
      <Link className="text-chalk-dim self-start text-sm underline" href={`/${lang}/games`}>
        ← {t("all")}
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold">{text.name}</h1>
        <p className="text-chalk-dim">{about(`${id}.summary`)}</p>
      </header>

      <Image
        className="border-ink mx-auto w-full max-w-sm rounded-2xl border-[3px]"
        src={`/games/${id}.png`}
        alt={t("screenshot", { name: text.name })}
        width={w}
        height={h}
        priority
      />

      <dl className="bg-ground-up border-ink grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl border-[3px] p-4 text-sm">
        <Fact label={t("playersLabel")}>
          {t("players", { min: facts.players.min, max: facts.players.max })}
          {facts.solo && <span className="text-chalk-faint"> · {t("solo")}</span>}
        </Fact>
        <Fact label={t("durationLabel")}>{t("duration", { sec: facts.durationSec })}</Fact>
        <Fact label={t("difficultyLabel")}>{difficulties ?? t("difficultyNone")}</Fact>
        <Fact label={t("kindLabel")}>{t(`kind.${facts.kind}`)}</Fact>
      </dl>

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">{t("howTo")}</h2>
        <p className="text-chalk-dim">{text.howTo}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-bold">{t("rules")}</h2>
        <ul className="text-chalk-dim flex list-disc flex-col gap-1.5 pl-5">
          {rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col items-center gap-2">
        <Link
          className="bg-gold text-ink border-ink min-h-11 rounded-full border-[3px] px-6 py-3 text-lg font-bold shadow-[0_4px_0_var(--color-gold-deep)]"
          href={`/${lang}`}
        >
          {t("play")}
        </Link>
        <p className="text-chalk-faint text-xs">{t("playHint")}</p>
      </section>

      <Footer />
    </main>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-chalk-faint text-xs">{label}</dt>
      <dd className="font-bold">{children}</dd>
    </div>
  );
}
