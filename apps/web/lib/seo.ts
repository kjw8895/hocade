// 검색·공유용 메타데이터 (SPEC M6-6·M10-1·M10-2, INFRA §10).
// 색인할 페이지는 pageMetadata로 canonical·hreflang·OG·Twitter를 한 번에 만든다.
// 같은 목록(indexedPaths)으로 sitemap.xml을 만들어 둘이 어긋나지 않게 한다
import type { Metadata, MetadataRoute } from "next";
import { publicGameIds } from "./gameInfo";
import { LOCALES, type Locale } from "./i18n/locale";
import { POLICY_PAGES } from "./policy";
import { USE_CASE_SLUGS } from "./useCases";

/** 운영 주소. canonical·OG·sitemap이 모두 이 주소를 가리킨다 (workers.dev 주소와 중복 방지) */
export const SITE_URL = "https://hocade.com";

export const SITE_NAME = "hocade";

/** 공용 OG 이미지 (public/og.png, 로고를 바탕 위에 올린 1200×630) */
export const OG_IMAGE = { url: "/og.png", width: 1200, height: 630 } as const;

/** x-default 언어 (영어권이 1차 타겟, SPEC Q81) */
const DEFAULT_HREFLANG: Locale = "en";

const OG_LOCALE: Record<Locale, string> = { ko: "ko_KR", en: "en_US" };

/**
 * 검색 등록 소유확인 메타 태그 (SPEC M6-18, INFRA §10). 두 루트 레이아웃이 같이 쓴다.
 * 네이버 서치어드바이저는 DNS 확인을 받지 않아 태그로 확인한다. `/`는 언어를 모르면 `/en`으로 보내고 링크 미리보기 봇에만
 * 정적 `/`를 주므로 (Worker redirectRoot, SPEC M10-50) `/`·`/ko`·`/en` 어느 쪽으로 와도 태그가 있어야 한다. Google·Bing은 DNS로 확인했다
 */
export const SITE_VERIFICATION: Metadata["verification"] = {
  other: { "naver-site-verification": "7a1565a2cbcb905f511d788cbbc844b613521da2" },
};

/** 탭·홈 화면 아이콘. 두 루트 레이아웃이 같이 쓴다 */
export const ICONS: Metadata["icons"] = {
  icon: [
    { url: "/favicon.ico", sizes: "any" },
    { url: "/icon.png", type: "image/png", sizes: "192x192" },
  ],
  apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
};

/**
 * 색인할 페이지의 lang 뒤 경로. "" = 홈.
 * 홈·게임 목록·공개 게임 소개·용도별 소개(M10-18)·오늘의 도전(M10-9)·서비스 소개(M10-53)·정책 페이지 (방·데모·`/`는 넣지 않는다, INFRA §10)
 */
export function indexedPaths(): string[] {
  return [
    "",
    "/games",
    "/daily",
    ...publicGameIds().map((id) => `/games/${id}`),
    ...USE_CASE_SLUGS.map((slug) => `/for/${slug}`),
    "/about",
    ...POLICY_PAGES.map((page) => `/${page}`),
  ];
}

/** 언어별 주소 (hreflang). 상대 주소이며 metadataBase·SITE_URL로 절대 주소가 된다 */
export function languageAlternates(path: string): Record<string, string> {
  return {
    ...Object.fromEntries(LOCALES.map((lang) => [lang, `/${lang}${path}`])),
    "x-default": `/${DEFAULT_HREFLANG}${path}`,
  };
}

export interface PageSeo {
  lang: string;
  /** lang 뒤 경로 ("" = 홈) */
  path: string;
  /** 브라우저 탭·검색 결과 제목 */
  title: string;
  description: string;
  /** 공유 미리보기 제목. 없으면 title */
  ogTitle?: string;
  /** 공유 미리보기 그림. 없으면 공용 OG 이미지 */
  image?: { url: string; width?: number; height?: number };
}

/** 색인할 페이지의 메타데이터: canonical(같은 주소), hreflang, OG, Twitter 카드 */
export function pageMetadata({
  lang,
  path,
  title,
  description,
  ogTitle,
  image,
}: PageSeo): Metadata {
  const url = `/${lang}${path}`;
  const images = [image ?? OG_IMAGE];
  const locale = lang as Locale;
  return {
    title,
    description,
    alternates: { canonical: url, languages: languageAlternates(path) },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      url,
      title: ogTitle ?? title,
      description,
      locale: OG_LOCALE[locale],
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => OG_LOCALE[l]),
      images,
    },
    twitter: { card: "summary_large_image", title: ogTitle ?? title, description, images },
  };
}

/**
 * 방 초대 링크(/K7QM)의 미리보기 (M10-1, Q83). 방 셸은 주소에 언어가 없고 빌드 때 한 벌이라
 * 한국어·영어를 한 줄씩 함께 적는다
 */
export const INVITE_PREVIEW = {
  title: "친구가 hocade 게임방에 초대했어요 · You're invited to a hocade game room",
  description:
    "설치·로그인 없이 링크로 바로 함께하는 미니게임 · Mini games with friends, no install or login",
};

/** `/`의 미리보기. `/`도 언어가 없어 두 언어를 함께 적는다 (색인은 하지 않는다, INFRA §10) */
export const ROOT_PREVIEW = {
  title: "hocade",
  description: "링크 하나로 친구와 하는 미니게임 · Mini games with friends from one link",
};

/** sitemap.xml 항목: 색인할 페이지 × 언어, 항목마다 hreflang 대체 주소 */
export function sitemapEntries(): MetadataRoute.Sitemap {
  const absolute = (map: Record<string, string>) =>
    Object.fromEntries(Object.entries(map).map(([k, v]) => [k, `${SITE_URL}${v}`]));
  return indexedPaths().flatMap((path) =>
    LOCALES.map((lang) => ({
      url: `${SITE_URL}/${lang}${path}`,
      alternates: { languages: absolute(languageAlternates(path)) },
    })),
  );
}
