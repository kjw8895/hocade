// Turnstile 사이트 키 (공개값). 정적 내보내기라 빌드할 때 박힌다.
// staging·production 빌드는 GitHub 환경 변수 TURNSTILE_SITE_KEY를 NEXT_PUBLIC_TURNSTILE_SITE_KEY로 넘긴다 (deploy.yml).
// 값이 없으면(로컬·CI 테스트) Cloudflare가 공개한 "항상 통과" 테스트 키를 쓴다.
// 운영 서버의 실제 비밀 키는 이 테스트 키가 낸 토큰을 거부하므로, 빌드 변수가 빠져도 검증이 우회되지는 않는다(방 생성이 실패한다)
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

export const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || TURNSTILE_TEST_SITE_KEY;
