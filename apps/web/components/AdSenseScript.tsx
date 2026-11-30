// 애드센스 스크립트 (SPEC M6-14). 사이트 소유권 확인과 이후 광고(M6-8 배너, M6-9 adBreak)가 같이 쓴다.
// 빌드 플래그 HOCADE_ADS="true"일 때만 넣는다 — 지금은 production 빌드만 켠다 (INFRA §3).
// next/script는 data-nscript 속성을 붙여 애드센스가 경고하므로 평범한 <script>를 쓴다. React가 <head>로 옮긴다
export const ADSENSE_CLIENT = "ca-pub-5369359731987332";

export const ADS_ENABLED = process.env.HOCADE_ADS === "true";

export function AdSenseScript() {
  if (!ADS_ENABLED) return null;
  return (
    <script
      async
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
      crossOrigin="anonymous"
    />
  );
}
