// 개발용: 진단 기록(?diag=1)을 맥의 수집 서버(scripts/diag-collector.mjs)로 1초마다 보낸다.
// 수집 서버는 페이지와 같은 호스트의 8790 포트에 있다고 본다 (로컬 개발 전용). 안 떠 있으면 조용히 버린다
const PORT = 8790;
const FLUSH_MS = 1000;
/** 수집 서버가 없을 때 쌓아 둘 줄 수 상한 */
const MAX_QUEUE = 2000;

export interface DiagSink {
  send(line: string): void;
  dispose(): void;
}

/** 기기를 구분하는 짧은 id (탭마다) */
const deviceId = () => {
  const ua = navigator.userAgent;
  const kind = /iPhone|iPad/.test(ua) ? "ios" : /Android/.test(ua) ? "android" : "pc";
  return `${kind}-${Math.random().toString(36).slice(2, 6)}`;
};

export function createDiagSink(page: string): DiagSink {
  const source = `${deviceId()} ${page}`;
  const url = `${window.location.protocol}//${window.location.hostname}:${PORT}/log`;
  let queue: string[] = [`열림 ${navigator.userAgent}`];
  const flush = () => {
    if (queue.length === 0) return;
    const lines = queue;
    queue = [];
    // text/plain이면 사전 요청(preflight) 없이 간다
    void fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify({ source, lines }),
      keepalive: true,
    }).catch(() => {});
  };
  const timer = setInterval(flush, FLUSH_MS);
  return {
    send(line) {
      queue.push(line);
      if (queue.length > MAX_QUEUE) queue.splice(0, queue.length - MAX_QUEUE);
    },
    dispose() {
      flush();
      clearInterval(timer);
    },
  };
}
