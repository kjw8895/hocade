import { texts } from "@hocade/games";
import { GAME_GROUP, type GameKind } from "@hocade/shared";
import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { Footer } from "../../../components/Footer";
import { manifestOf, publicGameIds } from "../../../lib/gameInfo";
import type { Locale } from "../../../lib/i18n/locale";
import { policyPieces } from "../../../lib/policy";
import { pageMetadata } from "../../../lib/seo";

// 서비스 소개 (M10-53, SPEC Q147). 만든 이유·쓰는 법·게임과 방식·개인정보 요약·운영과 문의.
// 문구는 메시지 `aboutPage`. 게임 수와 방식별 목록은 공개 게임(publicGameIds)에서 세므로 게임이 늘어도 문구를 고치지 않는다.
// 방식은 공개 게임이 있는 것만 보인다 (2026-12-24에는 한 무대형 공개 게임이 없어 3가지)

/** 방식을 보여 주는 순서. 세부 형태 목록(GAME_GROUP)의 순서를 따라 형태가 늘어도 여기는 고치지 않는다 */
const KIND_ORDER = Object.keys(GAME_GROUP) as GameKind[];

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: "aboutPage" });
  return pageMetadata({
    lang,
    path: "/about",
    title: `${t("title")} · hocade`,
    description: t("description"),
  });
}

/** 본문 한 줄. `{email}` 자리는 문의 이메일 링크가 된다 (정책 페이지와 같은 처리) */
function Line({ text }: { text: string }) {
  return (
    <p className="text-chalk-dim leading-relaxed">
      {policyPieces(text).map((piece, i) =>
        piece.kind === "email" ? (
          <a key={i} className="break-all underline" href={`mailto:${piece.text}`}>
            {piece.text}
          </a>
        ) : (
          piece.text
        ),
      )}
    </p>
  );
}

export default async function Page({ params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  setRequestLocale(lang);
  const t = await getTranslations("aboutPage");
  const tGames = await getTranslations("games");
  const tCommon = await getTranslations("common");

  const ids = publicGameIds();
  const kinds = KIND_ORDER.map((kind) => ({
    kind,
    ids: ids.filter((id) => manifestOf(id)?.kind === kind),
  })).filter((k) => k.ids.length > 0);
  const lines = (key: "why" | "how" | "privacy" | "contact") => t.raw(`${key}.body`) as string[];
  const link = "underline";

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 p-6" data-page="about">
      <Link className="text-chalk-dim self-start text-sm underline" href={`/${lang}`}>
        ← {tCommon("home")}
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-chalk-dim">{t("intro")}</p>
      </header>

      <section className="flex flex-col gap-2" data-section="why">
        <h2 className="font-bold">{t("why.heading")}</h2>
        {lines("why").map((line) => (
          <Line key={line} text={line} />
        ))}
      </section>

      <section className="flex flex-col gap-2" data-section="how">
        <h2 className="font-bold">{t("how.heading")}</h2>
        {lines("how").map((line) => (
          <Line key={line} text={line} />
        ))}
        <p className="text-chalk-dim leading-relaxed">
          {t.rich("how.daily", {
            daily: (chunks) => (
              <Link className={link} href={`/${lang}/daily`}>
                {chunks}
              </Link>
            ),
          })}
        </p>
      </section>

      <section className="flex flex-col gap-3" data-section="games">
        <h2 className="font-bold">{t("games.heading", { count: ids.length })}</h2>
        <p className="text-chalk-dim leading-relaxed">
          {t("games.intro", { kinds: kinds.length })}
        </p>
        {kinds.map(({ kind, ids: kindIds }) => (
          <div key={kind} className="flex flex-col gap-1.5" data-kind={kind}>
            <h3 className="text-sm font-bold">
              {t("games.kindHeading", { label: tGames(`kind.${kind}`), count: kindIds.length })}
            </h3>
            <p className="text-chalk-dim text-sm leading-relaxed">{t(`games.kinds.${kind}`)}</p>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
              {kindIds.map((id) => (
                <li key={id}>
                  <Link className={link} href={`/${lang}/games/${id}`}>
                    {texts[id as keyof typeof texts][lang as Locale].name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2" data-section="privacy">
        <h2 className="font-bold">{t("privacy.heading")}</h2>
        {lines("privacy").map((line) => (
          <Line key={line} text={line} />
        ))}
        <p className="text-chalk-dim leading-relaxed">
          {t.rich("privacy.more", {
            privacy: (chunks) => (
              <Link className={link} href={`/${lang}/privacy`}>
                {chunks}
              </Link>
            ),
            terms: (chunks) => (
              <Link className={link} href={`/${lang}/terms`}>
                {chunks}
              </Link>
            ),
          })}
        </p>
      </section>

      <section className="flex flex-col gap-2" data-section="contact">
        <h2 className="font-bold">{t("contact.heading")}</h2>
        {lines("contact").map((line) => (
          <Line key={line} text={line} />
        ))}
      </section>

      <Footer />
    </main>
  );
}
