import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// 데모 페이지(app/dev/*, 파일 이름 *.dev.tsx)는 HOCADE_DEV_PAGES=false 빌드에서 빠진다 (SPEC Q23, production)
const devPages = process.env.HOCADE_DEV_PAGES !== "false";

const nextConfig: NextConfig = {
  pageExtensions: devPages ? ["dev.tsx", "tsx", "ts"] : ["tsx", "ts"],
  // 정적 내보내기: apps/web/out 을 apps/server Worker가 정적 자산으로 서빙한다 (INFRA §4)
  output: "export",
  transpilePackages: ["@hocade/shared", "@hocade/games"],
  images: { unoptimized: true },
};

// 다국어 (ko·en). 정적 내보내기라 미들웨어는 쓰지 않는다 (i18n/routing.ts)
export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);
