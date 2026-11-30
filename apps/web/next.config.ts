import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// 데모 페이지(app/dev/*, 파일 이름 *.dev.tsx)는 HOCADE_DEV_PAGES=false 빌드에서 빠진다 (SPEC Q23, production)
const devPages = process.env.HOCADE_DEV_PAGES !== "false";

// 숨김 게임(manifest.status === "hidden")을 로비 선택지·소개 페이지에 넣는다 (M5-28).
// 데모 페이지와 같은 방식으로 배포 빌드(staging·prod)에서만 "false"로 끈다 — 서버는 HIDDEN_GAMES가 같은 일을 한다
const hiddenGames = process.env.HOCADE_HIDDEN_GAMES !== "false";

// 애드센스 스크립트를 <head>에 넣는다 (SPEC M6-14). 기본은 끔이고 배포 워크플로가 "true"를 준다 (지금은 production만)
const ads = process.env.HOCADE_ADS === "true";

const nextConfig: NextConfig = {
  pageExtensions: devPages ? ["dev.tsx", "tsx", "ts"] : ["tsx", "ts"],
  // HOCADE_HIDDEN_GAMES는 lib/lobby.ts·lib/gameInfo.ts, HOCADE_ADS는 components/AdSenseScript.tsx가 읽는다. 빌드 때 값으로 박힌다
  env: { HOCADE_HIDDEN_GAMES: String(hiddenGames), HOCADE_ADS: String(ads) },
  // 정적 내보내기: apps/web/out 을 apps/server Worker가 정적 자산으로 서빙한다 (INFRA §4)
  output: "export",
  transpilePackages: ["@hocade/shared", "@hocade/games"],
  images: { unoptimized: true },
};

// 다국어 (ko·en). 정적 내보내기라 미들웨어는 쓰지 않는다 (i18n/routing.ts)
export default createNextIntlPlugin("./i18n/request.ts")(nextConfig);
