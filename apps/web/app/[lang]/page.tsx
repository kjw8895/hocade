import { texts } from "@hocade/games";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Image from "next/image";
import Link from "next/link";
import { Footer } from "../../components/Footer";
import { GameStrip } from "../../components/GameStrip";
import { DailyChallenge } from "../../components/DailyChallenge";
import { CreateRoom, HomeSettings, JoinByCode } from "../../components/Home";
import { UseCaseLinks } from "../../components/UseCaseLinks";
import { gameShotSrc, publicGameIds } from "../../lib/gameInfo";
import type { Locale } from "../../lib/i18n/locale";
import { pageMetadata } from "../../lib/seo";
import sizes from "../../public/games/sizes.json";

/** public/logo.webp의 실제 픽셀 크기. 그림을 바꾸면 같이 고친다 (자리를 미리 잡아 화면이 밀리지 않게) */
const LOGO_SIZE = { width: 726, height: 601 };

const STEPS = ["step1", "step2", "step3"] as const;

// 홈 (SPEC M10-10): 한 줄 소개 → 방 만들기·코드로 입장 → 흐르는 게임 그림(M10-40) → 오늘의 도전(M10-9) → 소개 글 → 하는 법 3단계
// → 용도별 링크(M10-18) → 게임 카드. 방 만들기 버튼과 게임 그림은 폰 세로·가로 첫 화면에 다 보여야 한다 (M10-40).
// 처음 온 사람이 무엇을 하는 곳인지 알 수 있게 하고, 검색·광고 심사가 읽을 글도 둔다.
// 글은 서버(빌드)에서 그리고, 방 만들기·입장만 브라우저 조각(components/Home.tsx)이다

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "home" });
  return pageMetadata({ lang, path: "", title: t("title"), description: t("description") });
}

export default async function HomePage({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  const t = await getTranslations("home");
  const tGames = await getTranslations("games");
  const about = await getTranslations("gameAbout");
  const ids = publicGameIds();

  return (
    <main className="relative flex min-h-dvh flex-col" data-page="home">
      <HomeSettings className="absolute top-4 right-[max(1rem,env(safe-area-inset-right))]" />
      {/* 폰 가로(short)는 높이가 낮아 로고를 왼쪽에 두고 버튼·코드 입력을 한 줄로 편다. 좌우는 노치를 피한다 */}
      <section className="mx-auto flex w-full max-w-[27rem] flex-col items-center gap-3 px-6 pt-4 short:grid short:max-w-none short:grid-cols-[auto_1fr] short:gap-x-6 short:gap-y-2 short:pt-3 short:pr-[calc(max(1rem,env(safe-area-inset-right))+3.5rem)] short:pl-[max(1.5rem,env(safe-area-inset-left))] tall:gap-4 tall:pt-8">
        <h1 className="short:row-span-2">
          {/* 로고 그림 (docs/ART.md §5). 정적 내보내기라 next.config의 images.unoptimized로 원본 그대로 나간다 */}
          <Image
            src="/logo.webp"
            alt="hocade"
            width={LOGO_SIZE.width}
            height={LOGO_SIZE.height}
            priority
            className="h-auto w-[clamp(6rem,22svh,13.75rem)] short:w-[clamp(6rem,34svh,7.5rem)]"
          />
        </h1>
        <p className="text-center text-lg leading-snug font-bold short:self-end short:text-left short:text-base tall:text-2xl">
          {t("tagline")}
        </p>
        <div className="flex w-full flex-col gap-3 short:flex-row short:items-start short:self-start short:*:min-w-0 short:*:flex-1">
          <CreateRoom />
          <JoinByCode />
        </div>
      </section>

      <div className="mt-5 short:mt-3 tall:mt-8">
        <GameStrip lang={lang as Locale} />
      </div>

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-12 px-6 pt-2 pb-10">
        {/* 방 만들기·게임 그림이 첫 화면에 남도록(M10-40) 게임 그림 줄 아래에 둔다 */}
        <DailyChallenge />
        <p className="text-chalk-dim mx-auto max-w-sm text-center text-sm">{t("intro")}</p>

        <section className="flex flex-col gap-4" data-section="how">
          <h2 className="text-center text-lg font-bold">{t("howTitle")}</h2>
          <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {STEPS.map((step, i) => (
              <li
                key={step}
                className="bg-ground-up border-ink flex items-center gap-3 rounded-2xl border-[3px] p-4 sm:flex-col sm:text-center"
              >
                <span
                  className="bg-gold text-ink border-ink flex size-9 shrink-0 items-center justify-center rounded-full border-[3px] font-bold"
                  aria-hidden
                >
                  {i + 1}
                </span>
                <span className="text-sm">{t(step)}</span>
              </li>
            ))}
          </ol>
        </section>

        <UseCaseLinks lang={lang} />

        <section className="flex flex-col gap-4" data-section="games">
          <h2 className="text-center text-lg font-bold">{t("gamesTitle")}</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {ids.map((id) => {
              const name = texts[id as keyof typeof texts][lang as Locale].name;
              const [w, h] = sizes[id as keyof typeof sizes];
              return (
                <li key={id}>
                  <Link
                    className="bg-ground-up border-ink flex h-full items-center gap-3 rounded-2xl border-[3px] p-3 shadow-[0_4px_0_var(--color-ink)]"
                    href={`/${lang}/games/${id}`}
                    data-game={id}
                  >
                    <Image
                      // 세로·가로 캔버스가 섞여 있어 잘라내지 않고 전체를 보여 준다 (게임 목록과 같다)
                      className="bg-ground-deep border-ink aspect-[3/4] w-16 shrink-0 rounded-lg border-2 object-contain"
                      src={gameShotSrc(id, lang as Locale)}
                      alt={tGames("screenshot", { name })}
                      width={w}
                      height={h}
                    />
                    <div className="flex min-w-0 flex-col gap-1">
                      <h3 className="font-bold">{name}</h3>
                      <p className="text-chalk-dim text-sm whitespace-pre-line">
                        {about(`${id}.summary`)}
                      </p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <Footer />
      </div>
    </main>
  );
}
