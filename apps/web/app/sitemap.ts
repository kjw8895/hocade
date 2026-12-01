import type { MetadataRoute } from "next";
import { sitemapEntries } from "../lib/seo";

// sitemap.xml (SPEC M6-6). 정적 내보내기라 빌드 때 out/sitemap.xml 한 장으로 만든다. 목록은 lib/seo.ts의 indexedPaths
export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapEntries();
}
