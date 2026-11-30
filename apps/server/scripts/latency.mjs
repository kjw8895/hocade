// B형 지연 측정 봇 (SPEC M4-18·M4-20). 사람이 만든 방에 게스트 1명으로 붙어 잰다:
//  - WebSocket ping/pong 왕복 (로비, 경기 중)
//  - 스냅샷 도착 간격 (서버 틱 규칙성), 서버 틱 속도
//  - 입력 → ack 지연 (입력을 보낸 뒤 그 seq가 ack된 스냅샷이 오기까지) = 왕복 + 서버 입력 줄 + 틱 대기
// 방 생성은 Turnstile을 거치므로 사람이 브라우저로 방을 만들고, 봇이 들어오면 여의봉으로 시작한다.
// 라운드가 끝나면 결과를 찍고 나간다. 의존성 없음 (Node 22+의 fetch·WebSocket)
//
// 쓰기:
//   pnpm --filter @hocade/server latency -- 6Y5Z                                  # staging
//   pnpm --filter @hocade/server latency -- 6Y5Z http://localhost:8787            # local
//
// 봇 1명·1라운드라 DO 요청은 수백~천 건 수준이다 (.claude/rules/cloudflare-safety.md 비용 관련)
const args = process.argv.slice(2).filter((a) => a !== "--"); // pnpm run이 붙여 주는 구분자
const code = (args[0] ?? "").toUpperCase();
const origin = args[1] ?? "https://hocade-staging.hocade.workers.dev";
if (!code) throw new Error("방 코드를 주세요");

const PROTOCOL_VERSION = 5;
const TICK_MS = 50;
/** 브라우저와 같게 (packages/shared/netcode.ts INPUT_BATCH) */
const BATCH = 1;

const post = async (path, body) => {
  const res = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return res.json();
};

const now = () => performance.now();
const stats = (xs) => {
  if (xs.length === 0) return "없음";
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  return `n=${xs.length} 평균 ${avg.toFixed(1)} · 중앙 ${q(0.5).toFixed(1)} · p90 ${q(0.9).toFixed(1)} · p99 ${q(0.99).toFixed(1)} · 최소 ${s[0].toFixed(1)} · 최대 ${s[s.length - 1].toFixed(1)} ms`;
};

const { token } = await post("/api/guest", {});
const { ticket } = await post(`/api/rooms/${code}/ticket`, {
  guestToken: token,
  nickname: "측정봇",
});
const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/ws/${code}`);
await new Promise((ok, no) => {
  ws.addEventListener("open", ok, { once: true });
  ws.addEventListener("error", no, { once: true });
});
const send = (m) => ws.send(JSON.stringify(m));
send({ t: "hello", v: PROTOCOL_VERSION, ticket, client: { platform: "web", build: "measure" } });

let me;
let phase = "lobby";
const pings = { lobby: [], playing: [] };
const pending = new Map();
const snapGaps = [];
let lastSnapAt;
let firstSnap; // {at, tick}
let lastSnap;
const sentAt = new Map(); // seq → 보낸 시각
const ackLat = [];
let lastAck = 0;
let pos = null;
let seq = 0;
let outbox = [];
let streamTimer;
let pingTimer;
let angle = 0;

const startPing = () => {
  clearInterval(pingTimer);
  pingTimer = setInterval(() => {
    const c = Math.floor(Math.random() * 1e9);
    pending.set(c, { at: now(), phase });
    send({ t: "ping", c });
  }, 500);
};
startPing();

const startInput = () => {
  clearInterval(streamTimer);
  streamTimer = setInterval(() => {
    // 가운데 근처에서 천천히 원을 그린다 (떨어지지 않게). 찌르지 않는다
    let move;
    const d = pos ? Math.hypot(pos.x, pos.y) : 0;
    if (pos && d > 1.2) move = { x: -pos.x / d, y: -pos.y / d };
    else {
      angle += 0.15;
      move = { x: Math.cos(angle), y: Math.sin(angle) };
    }
    outbox.push({ move });
    seq += 1;
    if (outbox.length < BATCH) return;
    const first = seq - outbox.length + 1;
    const t = now();
    for (let k = first; k <= seq; k++) sentAt.set(k, t);
    send({ t: "input", seq: first, i: outbox });
    outbox = [];
  }, TICK_MS);
};

const finish = () => {
  clearInterval(streamTimer);
  clearInterval(pingTimer);
  console.log(`\n=== 측정 결과 (방 ${code}, ${origin}) ===`);
  console.log(`ping 왕복 (로비):     ${stats(pings.lobby)}`);
  console.log(`ping 왕복 (경기 중):  ${stats(pings.playing)}`);
  console.log(`스냅샷 도착 간격:     ${stats(snapGaps)}`);
  if (firstSnap && lastSnap && lastSnap.at > firstSnap.at) {
    const rate = ((lastSnap.tick - firstSnap.tick) * 1000) / (lastSnap.at - firstSnap.at);
    console.log(`서버 틱 속도:         ${rate.toFixed(2)} 틱/초 (목표 20)`);
  }
  console.log(`입력→ack 지연:        ${stats(ackLat)}`);
  console.log(
    "  (= 왕복 + 서버 입력 줄 대기 + 틱 대기. 입력은 틱마다 보내 묶음 대기가 없다, ADR-27)",
  );
  const gapsOver = (ms) => snapGaps.filter((g) => g > ms).length;
  console.log(`스냅샷 간격 > 80ms: ${gapsOver(80)}회, > 150ms: ${gapsOver(150)}회`);
  ws.close();
  process.exit(0);
};

ws.addEventListener("message", (e) => {
  const msg = JSON.parse(e.data);
  const t = now();
  if (msg.t === "welcome") {
    me = msg.you;
    phase = msg.state.phase;
    console.log(`입장: ${me}, 페이즈 ${phase}. 방장 화면에서 여의봉으로 시작해 주세요.`);
    return;
  }
  if (msg.t === "pong") {
    const p = pending.get(msg.c);
    if (!p) return;
    pending.delete(msg.c);
    (p.phase === "playing" ? pings.playing : pings.lobby).push(t - p.at);
    return;
  }
  if (msg.t === "state" && msg.patch?.phase) {
    const prev = phase;
    phase = msg.patch.phase;
    console.log(`페이즈 ${prev} → ${phase}`);
    if (phase === "playing") startInput();
    else clearInterval(streamTimer);
    if (prev === "playing" && phase !== "playing") setTimeout(finish, 3000);
    return;
  }
  if (msg.t === "snap") {
    if (lastSnapAt !== undefined && msg.tick > 0) snapGaps.push(t - lastSnapAt);
    lastSnapAt = t;
    if (msg.tick > 0) {
      firstSnap ??= { at: t, tick: msg.tick };
      lastSnap = { at: t, tick: msg.tick };
    }
    const b = msg.s?.bodies?.find((x) => x.id === me);
    if (b) pos = { x: b.x, y: b.y };
    const ack = msg.ack?.[me];
    if (ack !== undefined && ack > lastAck) {
      for (let k = lastAck + 1; k <= ack; k++) {
        const at = sentAt.get(k);
        if (at !== undefined) ackLat.push(t - at);
        sentAt.delete(k);
      }
      lastAck = ack;
    }
    return;
  }
  if (msg.t === "error") console.log("error", msg.code);
});
ws.addEventListener("close", () => {
  console.log("연결 끊김");
  finish();
});
process.on("SIGINT", finish);
