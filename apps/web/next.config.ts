import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 정적 내보내기: apps/web/out 을 apps/server Worker가 정적 자산으로 서빙한다 (INFRA §4)
  output: "export",
  transpilePackages: ["@hocade/shared", "@hocade/games"],
  images: { unoptimized: true },
};

export default nextConfig;
