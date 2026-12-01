import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { USE_CASE_SLUGS } from "../lib/useCases";

/**
 * "이럴 때 좋아요": 용도별 소개 페이지로 가는 링크 (SPEC M10-18). 홈과 게임 목록에 둔다.
 * 검색엔진이 용도 페이지를 찾아가는 내부 링크이기도 하다
 */
export async function UseCaseLinks({ lang }: { lang: string }) {
  const t = await getTranslations("useCases");
  return (
    <section className="flex flex-col gap-3" data-section="use-cases">
      <h2 className="text-center text-lg font-bold">{t("sectionTitle")}</h2>
      <ul className="flex flex-wrap justify-center gap-2">
        {USE_CASE_SLUGS.map((slug) => (
          <li key={slug}>
            <Link
              className="bg-ground-up border-ink block rounded-full border-[3px] px-4 py-2 text-sm font-bold"
              href={`/${lang}/for/${slug}`}
            >
              {t(`${slug}.label`)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
