// 방 왕복 측정 (SPEC M4-18·M4-23, Q143). 사람이 만든 방에 게스트 1명("측정")으로 들어가 로비에서
// WebSocket ping/pong 왕복을 잰다. 경기는 시작하지 않고, 끝나면 바로 나간다. 의존성 없음 (Node 22+의 fetch·WebSocket)
//  - colo: 이 컴퓨터가 들어간 Cloudflare 엣지 (/cdn-cgi/trace). 한국 KT는 LAX로 가기도 한다 (INFRA §1)
//  - 왕복: ping 40번(250ms 간격)의 최소·중앙값·90%·최대 (ms). 엣지 → 방 DO 구간이 포함된다
// 방 생성은 Turnstile을 거치므로 사람이 브라우저로 방을 만들고 코드를 넘긴다. 입장권은 Turnstile 없이 받는다
//
// 쓰기:
//   pnpm --filter @hocade/server latency -- KJED                                  # staging
//   pnpm --filter @hocade/server latency -- 4GPQ https://hocade.com               # production
//   pnpm --filter @hocade/server latency -- KJED http://localhost:8787            # local
//
// 요청은 게스트·입장권 2건 + 메시지 40여 건이다 (.claude/rules/cloudflare-safety.md 비용 관련)
// M5-48에서 지운 예전 측정 봇(여의봉 경기까지 돌림)을 왕복만 재는 것으로 다시 만들었다
import { readFileSync } from "node:fs";
import { URL } from "node:url";

const args = process.argv.slice(2).filter((a) => a !== "--"); // pnpm run이 붙여 주는 구분자
const code = (args[0] ?? "").toUpperCase();
const origin = args[1] ?? "https://hocade-staging.hocade.workers.dev";
if (!code) throw new Error("방 코드를 주세요");

const PINGS = 40;
const GAP_MS = 250;
/** 레포의 프로토콜 버전을 그대로 쓴다 (숫자를 적어 두면 버전이 오를 때 낡는다) */
const PROTOCOL_VERSION = Number(
  /PROTOCOL_VERSION = (\d+)/.exec(
    readFileSync(new URL("../../../packages/shared/protocol.ts", import.meta.url), "utf8"),
  )?.[1],
);

const post = async (path, body) => {
  const res = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return res.json();
};

const trace = await (await fetch(`${origin}/cdn-cgi/trace`)).text();
const colo = /colo=(\w+)/.exec(trace)?.[1] ?? "?";
const guest = await post("/api/guest", {});
const ticket = await post(`/api/rooms/${code}/ticket`, {
  guestToken: guest.token,
  nickname: "측정",
});
const room = ticket.roomId ? `?room=${encodeURIComponent(ticket.roomId)}` : "";
const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/ws/${code}${room}`);

const rtts = [];
await new Promise((resolve, reject) => {
  const ping = () => ws.send(JSON.stringify({ t: "ping", c: performance.now() }));
  ws.onerror = () => reject(new Error("WebSocket 오류"));
  ws.onopen = () =>
    ws.send(
      JSON.stringify({
        t: "hello",
        v: PROTOCOL_VERSION,
        ticket: ticket.ticket,
        client: { platform: "web", build: "latency" },
      }),
    );
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === "welcome") return ping();
    if (m.t === "pong") {
      rtts.push(performance.now() - m.c);
      if (rtts.length >= PINGS) return resolve();
      setTimeout(ping, GAP_MS);
    }
    if (m.t === "upgradeRequired") {
      reject(
        new Error(`서버 프로토콜이 다르다 (레포 ${PROTOCOL_VERSION}). 배포된 버전을 확인할 것`),
      );
    }
    if (m.t === "error") reject(new Error(`서버 오류 ${m.code}`));
  };
});
ws.close(1000);

const sorted = [...rtts].sort((a, b) => a - b);
const at = (q) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
console.log(`방 ${code} (${origin}), 엣지 ${colo}, ping ${sorted.length}번`);
console.log(`왕복 ms: 최소 ${at(0)} · 중앙값 ${at(0.5)} · 90% ${at(0.9)} · 최대 ${at(1)}`);
