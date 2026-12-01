import type { MetadataRoute } from "next";
import { SITE_URL } from "../lib/seo";

// robots.txt (SPEC M6-6). 모두 허용하고 sitemap 주소를 알린다. 방(/K7QM)은 Worker의 X-Robots-Tag·페이지 메타로,
// workers.dev 주소(staging·preview·prod)는 public/_headers의 X-Robots-Tag로 막는다 (INFRA §10).
// 운영에서는 Cloudflare 관리형 robots.txt(content signals)가 이 파일 앞에 붙을 수 있다
export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/" }, sitemap: `${SITE_URL}/sitemap.xml` };
}
