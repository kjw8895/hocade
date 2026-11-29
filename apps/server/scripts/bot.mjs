// 봇 클라이언트 (M4-8). 로컬 wrangler dev에 게스트 여러 명으로 붙어 한 경기를 돌리고,
// 경기 하나에 드는 **DO 요청 수**(= 서버가 받은 메시지)와 받은 스냅샷 양을 센다.
// 혼자 조작감을 볼 때도 쓴다: --join <코드>로 붙이면 브라우저 한 창으로 봇들과 붙어 볼 수 있다.
//
// 의존성 없음 (Node 22+의 fetch·WebSocket). 서버는 Playwright와 같은 방식으로 띄운다:
//   pnpm build
//   pnpm --filter @hocade/server exec wrangler dev --port 8787 \
//     --var TURNSTILE_SECRET_KEY:1x0000000000000000000000000000000AA
//
// 쓰기:
//   pnpm --filter @hocade/server bot                       # 4명, 여의봉 1라운드, 측정
//   pnpm --filter @hocade/server bot -- --players 12
//   # 혼자 조작감 보기: 브라우저로 **먼저** 방을 만들어 입장하고(그래야 사람이 방장이다) 그 코드로 봇을 붙인다
//   pnpm --filter @hocade/server bot -- --join K7QM --players 3 --keep
//   # staging 방에 붙이기 (origin이 로컬이 아니면 봇마다 IP인 척하지 않는다, freshIp 주석)
//   pnpm --filter @hocade/server bot -- --origin https://hocade-staging.hocade.workers.dev --join K7QM --players 4 --keep
//
// local 또는 staging에서만 돌린다 (.claude/rules/cloudflare-safety.md: 부하 테스트는 local 또는 staging,
// 실행 전에 예상 요청 수와 비용을 사용자에게 알린다).

const DEFAULTS = {
  origin: "http://localhost:8787",
  players: 4,
  game: "poke-out",
  rounds: 1,
  /** 봇 한 명이 1초에 입력을 몇 번 바꾸는지 (사람이 바쁘게 조작할 때의 어림값) */
  inputHz: 4,
  /** 경기가 끝나도 연결을 유지할지 (브라우저로 같이 놀 때) */
  keep: false,
  /** 이미 있는 방에 붙는다 (방장은 사람) */
  join: "",
};

const PROTOCOL_VERSION = 5;
/** 서버 틱 간격과 묶음 크기 (packages/shared/netcode.ts INPUT_BATCH, ADR-23) */
const TICK_MS = 50;
const INPUT_BATCH = 1;
/** 이 반지름(무대 단위)보다 멀어지면 가운데로 돌아온다. 무대는 4 + 0.5×인원으로 시작한다 */
const SAFE_RADIUS = 2;
const MOVES = [
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
  { x: 0, y: -1 },
  { x: 1, y: -1 },
];

function parseArgs(argv) {
  const opts = { ...DEFAULTS };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--") continue; // pnpm run이 붙여 주는 구분자
    const key = argv[i].replace(/^--/, "");
    if (!(key in DEFAULTS)) throw new Error(`모르는 옵션: ${argv[i]}`);
    if (typeof DEFAULTS[key] === "boolean") opts[key] = true;
    else if (typeof DEFAULTS[key] === "number") opts[key] = Number(argv[++i]);
    else opts[key] = argv[++i];
  }
  return opts;
}

/**
 * 요청 제한(SPEC Q28·Q34)이 봇끼리 묶이지 않게 봇마다 다른 IP인 척한다. **로컬에서만** 쓴다 —
 * Cloudflare 엣지는 사설 IP가 든 CF-Connecting-IP를 덮어쓰지 않고 막는다 (403, error 1000)
 */
let ipSeq = 0;
const freshIp = () => `10.99.${(++ipSeq >> 8) % 256}.${ipSeq % 256}`;
const isLocal = (origin) => /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(origin);

async function postJson(origin, path, body, ip) {
  const res = await fetch(`${origin}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      // 원격(staging)에서는 봇들이 내 IP 하나를 같이 쓴다 (입장에 봇당 2건이라 분당 60건 제한에 걸리지 않는다)
      ...(isLocal(origin) ? { "CF-Connecting-IP": ip } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} → ${res.status} ${await res.text()}`);
  return res.json();
}

/** 측정값: 서버가 받은 것(DO 요청으로 과금)과 봇이 받은 것(과금 아님, 대역폭) */
function newCount() {
  return {
    sent: 0,
    sentBytes: 0,
    snaps: 0,
    snapBytes: 0,
    other: 0,
    otherBytes: 0,
    /** 첫·마지막 스냅샷 시각. 틱이 도는 동안이 DO가 깨어 있는 시간이다 */
    firstSnapAt: undefined,
    lastSnapAt: 0,
  };
}

class Bot {
  constructor(index, opts, counts) {
    this.index = index;
    this.opts = opts;
    this.counts = counts;
    this.ip = freshIp();
    this.nickname = `봇${index + 1}`;
    this.phase = "lobby";
    this.inputTimer = undefined;
    this.move = MOVES[index % MOVES.length];
    this.attacking = false;
    /** 마지막 스냅샷에서 읽은 내 위치 (무대 단위). 안쪽으로 돌아오는 데 쓴다 */
    this.pos = null;
    this.alive = true;
  }

  async connect(code) {
    const { token } = await postJson(this.opts.origin, "/api/guest", {}, this.ip);
    const { ticket } = await postJson(
      this.opts.origin,
      `/api/rooms/${code}/ticket`,
      { guestToken: token, nickname: this.nickname },
      this.ip,
    );
    const url = `${this.opts.origin.replace(/^http/, "ws")}/ws/${code}`;
    this.ws = new WebSocket(url);
    this.ws.addEventListener("message", (e) => this.onMessage(e.data));
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    // WebSocket 업그레이드 요청 1건도 DO 요청이다
    this.counts.upgrades++;
    this.send({
      t: "hello",
      v: PROTOCOL_VERSION,
      ticket,
      client: { platform: "web", build: "bot" },
    });
    await new Promise((resolve) => {
      this.onWelcome = resolve;
    });
  }

  send(msg) {
    const raw = JSON.stringify(msg);
    this.counts.sent++;
    this.counts.sentBytes += raw.length;
    this.ws.send(raw);
  }

  onMessage(raw) {
    const msg = JSON.parse(raw);
    if (msg.t === "snap") {
      this.counts.snaps++;
      this.counts.snapBytes += raw.length;
      this.counts.firstSnapAt ??= Date.now();
      this.counts.lastSnapAt = Date.now();
      this.readMyBody(msg.s);
      return;
    }
    this.counts.other++;
    this.counts.otherBytes += raw.length;
    if (msg.t === "welcome") {
      this.me = msg.you;
      this.phase = msg.state.phase;
      this.onWelcome?.();
      return;
    }
    if (msg.t === "error") console.error(`${this.nickname}: error ${msg.code}`);
    if (msg.t === "state" && msg.patch.phase) this.setPhase(msg.patch.phase);
    this.onServerMsg?.(msg);
  }

  /**
   * 스냅샷에서 내 위치를 읽는다. 여의봉(B형) 모양(bodies[{id,x,y,outAt}])을 가정하고,
   * 다른 모양이면 그냥 무작위로 움직인다 (측정에는 영향이 없다)
   */
  readMyBody(snapshot) {
    // 사람마다 진행(인내의 계단)은 bodies가 {id: 몸} 객체다. 읽지 않고 무작위로 움직인다
    if (!Array.isArray(snapshot?.bodies)) return;
    const me = snapshot.bodies.find((b) => b.id === this.me);
    if (!me) return;
    this.pos = { x: me.x, y: me.y };
    this.alive = me.outAt === null;
  }

  setPhase(phase) {
    this.phase = phase;
    // 틱이 도는 동안에만 조작한다 (ARCHITECTURE §7: 움직이는 동안 틱마다 입력, 초당 20회)
    if (phase === "playing") this.startInput();
    else this.stopInput();
  }

  startInput() {
    this.stopInput();
    this.current = { move: { x: 0, y: 0 } };
    this.outbox = [];
    this.inputTimer = setInterval(() => {
      // inputHz마다 방향을 바꾸고 가끔 찌른다 (사람이 바쁘게 조작할 때의 어림값).
      // 무대 바깥쪽에 있으면 가운데로 돌아온다: 무작위로만 움직이면 몇 초 만에 다 떨어져
      // 한 판이 끝나 버려서 측정이 되지 않는다 (사람은 떨어지지 않으려 한다)
      this.move = this.outward() ?? MOVES[Math.floor(Math.random() * MOVES.length)];
      this.current = {
        move: this.move,
        action1: Math.random() < 0.25,
        run: Math.random() < 0.3,
      };
    }, 1000 / this.opts.inputHz);
    // 틱마다 지금 입력 하나를 만들어 INPUT_BATCH개씩 묶어 보낸다 (봇은 늘 움직이므로 쉬지 않는다 = 최악의 메시지 수)
    this.streamTimer = setInterval(() => {
      this.seq = (this.seq ?? 0) + 1;
      this.outbox.push(this.current);
      if (this.outbox.length < INPUT_BATCH) return;
      this.send({ t: "input", seq: this.seq - this.outbox.length + 1, i: this.outbox });
      this.outbox = [];
    }, TICK_MS);
  }

  /** 가운데에서 멀면 안쪽을 향하는 방향, 아니면 null (무작위로 둔다) */
  outward() {
    if (!this.pos) return null;
    const d = Math.hypot(this.pos.x, this.pos.y);
    if (d < SAFE_RADIUS) return null;
    return { x: -this.pos.x / d, y: -this.pos.y / d };
  }

  stopInput() {
    clearInterval(this.inputTimer);
    clearInterval(this.streamTimer);
    this.inputTimer = undefined;
    this.streamTimer = undefined;
  }

  close() {
    this.stopInput();
    this.ws?.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const counts = { ...newCount(), upgrades: 0, http: 0 };
  const t0 = Date.now();

  let code = opts.join.toUpperCase();
  if (!code) {
    const created = await postJson(
      opts.origin,
      "/api/rooms",
      { turnstileToken: "XXXX.DUMMY.TOKEN.XXXX" },
      freshIp(),
    );
    code = created.code;
    counts.http += 1; // RoomHub DO 요청 (코드 발급)
  }
  console.log(`방 ${code} · 봇 ${opts.players}명 · ${opts.origin}/${code}`);

  const bots = Array.from({ length: opts.players }, (_, i) => new Bot(i, opts, counts));
  for (const bot of bots) {
    await bot.connect(code);
    counts.http += 2; // /api/guest(DO 아님) + /api/rooms/:code/ticket(RoomHub DO)
  }
  console.log(`${bots.length}명 입장 완료`);

  const host = bots[0];
  const finished = new Promise((resolve) => {
    host.onServerMsg = (msg) => {
      if (msg.t === "state" && msg.patch.phase === "final") resolve();
    };
  });

  if (!opts.join) {
    // 방장 봇이 설정을 맞추고 시작한다
    host.send({
      t: "settings",
      settings: {
        capacity: 12,
        rounds: Array.from({ length: opts.rounds }, () => opts.game),
        difficulty: "normal",
      },
    });
    await new Promise((r) => setTimeout(r, 300));
    host.send({ t: "start" });
  } else {
    console.log("이미 있는 방에 붙었습니다. 먼저 들어와 있던 사람이 방장이니 그쪽에서 시작하세요.");
  }

  if (opts.keep) {
    console.log("Ctrl+C로 끝냅니다.");
    await new Promise(() => {});
  }

  await finished;
  const elapsedMs = Date.now() - t0;
  for (const bot of bots) bot.close();
  report(opts, counts, elapsedMs);
  process.exit(0);
}

function report(opts, counts, elapsedMs) {
  // DO 요청으로 과금되는 것: WebSocket 업그레이드 fetch + 받은 메시지 하나하나 + alarm
  // alarm: 라운드마다 카운트다운·플레이·결과 마감 3번 + 최종 마감 1번 (room/match.ts)
  const alarms = opts.rounds * 3 + 1;
  const doRequests = counts.upgrades + counts.sent + alarms + 1 + opts.players; // +RoomHub create/resolve
  // 틱 타이머가 도는 동안 DO는 Hibernation에 들지 못한다 = 깨어 있는 시간 (INFRA §5)
  const playSec = counts.firstSnapAt ? (counts.lastSnapAt - counts.firstSnapAt) / 1000 : 0;
  const gbs = (playSec * 128) / 1024; // DO는 128MB로 과금

  const rows = [
    ["인원", opts.players],
    ["라운드", `${opts.rounds} (${opts.game})`],
    ["걸린 시간", `${(elapsedMs / 1000).toFixed(1)}초`],
    ["플레이(틱이 돈) 시간", `${playSec.toFixed(1)}초`],
    ["―", "―"],
    ["WS 업그레이드 (DO 요청)", counts.upgrades],
    ["클라이언트 → 서버 메시지 (DO 요청)", counts.sent],
    ["  보낸 바이트", `${(counts.sentBytes / 1024).toFixed(1)} KB`],
    ["alarm (DO 요청, 계산값)", alarms],
    ["HTTP (방 생성·티켓 등)", counts.http],
    ["**경기 1판 DO 요청 합계**", doRequests],
    ["―", "―"],
    ["받은 스냅샷", counts.snaps],
    ["  스냅샷 바이트", `${(counts.snapBytes / 1024).toFixed(1)} KB`],
    ["  1인당 스냅샷", (counts.snaps / opts.players).toFixed(0)],
    ["받은 그 밖의 메시지", counts.other],
    ["―", "―"],
    ["DO 실행 시간 추정 (GB-s)", gbs.toFixed(1)],
  ];
  console.log("\n" + rows.map(([k, v]) => `${String(k).padEnd(36)} ${v}`).join("\n"));
  console.log(
    "\nGB-s는 '플레이 시간 × 128MB' 어림값이다. 실제 값은 staging 배포 뒤 Cloudflare 대시보드에서 본다 (SPEC M4-8).",
  );
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
