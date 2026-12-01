import { getTranslations } from "next-intl/server";
import Link from "next/link";
import {
  POLICY_EFFECTIVE_DATE,
  policyPieces,
  type PolicyPage,
  type PolicySection,
} from "../lib/policy";
import { Footer } from "./Footer";

// 정책 페이지 본문 (M6-5). 개인정보처리방침·이용약관이 같은 모양이라 하나로 그린다.
// 문구는 메시지 `<page>Page`(제목·소개·절 목록), 이메일·시행일은 lib/policy.ts

function Line({ text }: { text: string }) {
  return (
    <>
      {policyPieces(text).map((piece, i) =>
        piece.kind === "text" ? (
          piece.text
        ) : (
          <a
            key={i}
            className="break-all underline"
            href={piece.kind === "email" ? `mailto:${piece.text}` : piece.text}
            {...(piece.kind === "url" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {piece.text}
          </a>
        ),
      )}
    </>
  );
}

export async function PolicyArticle({ lang, page }: { lang: string; page: PolicyPage }) {
  const t = await getTranslations(`${page}Page`);
  const tPolicy = await getTranslations("policy");
  const tCommon = await getTranslations("common");
  const sections = t.raw("sections") as PolicySection[];

  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col gap-8 p-6" data-page={page}>
      <Link className="text-chalk-dim self-start text-sm underline" href={`/${lang}`}>
        ← {tCommon("home")}
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold">{t("title")}</h1>
        <p className="text-chalk-faint text-sm">
          {tPolicy("effective", { date: POLICY_EFFECTIVE_DATE })}
        </p>
        <p className="text-chalk-dim">{t("intro")}</p>
      </header>

      {sections.map(({ heading, body }) => (
        <section key={heading} className="flex flex-col gap-2">
          <h2 className="font-bold">{heading}</h2>
          {body.map((line) => (
            <p key={line} className="text-chalk-dim text-sm leading-relaxed">
              <Line text={line} />
            </p>
          ))}
        </section>
      ))}

      <Footer />
    </main>
  );
}
