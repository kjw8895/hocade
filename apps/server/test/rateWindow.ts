// 요청 제한(Rate Limiting 바인딩) 테스트용. 로컬 구현(miniflare)은 제한 구간을 시계에 맞춰 나눈다
// (epoch = floor(지금 / 구간)). 한도를 채우는 사이 구간이 바뀌면 카운트가 0부터 다시 세어져 한도+1번째도 통과한다 —
// CI에서 이 때문에 가끔 실패했다 (2026-12-14 socketLimit, SPEC M7-24). 한도를 채우기 전에 부른다
const PERIOD_MS = 60_000;
/** 구간이 끝나기까지 이만큼도 안 남았으면 다음 구간까지 기다린다 (한도 60번을 보내는 데 CI에서 수 초) */
const MARGIN_MS = 20_000;

/** 지금 구간에 한도를 채울 시간이 넉넉히 남도록, 모자라면 다음 구간이 시작될 때까지 기다린다 (최대 MARGIN_MS) */
export async function freshWindow(): Promise<void> {
  const left = PERIOD_MS - (Date.now() % PERIOD_MS);
  if (left < MARGIN_MS) await new Promise((resolve) => setTimeout(resolve, left + 100));
}

/** freshWindow로 기다릴 수 있는 테스트의 제한시간 (ms) */
export const WINDOW_TEST_TIMEOUT = 60_000;
