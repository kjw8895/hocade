// Worker 진입 파일: 핸들러(default)와 DO 클래스만 export한다. 다른 값을 export하면 workerd가 시작하지 못한다
import { checkNickname, FALLBACK_LOCALE, negotiateLocale, normalizeRoomCode } from "@hocade/shared";
import { z } from "zod";
import { handleDailyFinish, handleDailyLookup, handleDailyStart, purgeOldDaily } from "./daily";
import { coloOf } from "./device";
import { purgeOldMatches } from "./matchLog";
import { writeMetric } from "./metrics";
import { ROOM_HUB_NAME } from "./RoomHub";
import { roomRegion } from "./region";
import { unknownRoomSocket } from "./room/handshake";
import { verifyTurnstile } from "./turnstile";
import { issueGuestToken, issueTicket, newGuestId, verifyGuestToken } from "./token";

export { GameRoom } from "./room/GameRoom";
export { RoomHub } from "./RoomHub";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }
    if (url.pathname === "/") {
      return redirectRoot(request, env, url);
    }
    if (url.pathname === "/api/guest") {
      return handleGuest(request, env);
    }
    if (url.pathname === "/api/rooms") {
      return handleCreateRoom(request, env);
    }
    if (url.pathname === "/api/daily") {
      return handleDailyLookup(request, env);
    }
    if (url.pathname === "/api/daily/start") {
      return handleDailyStart(request, env);
    }
    if (url.pathname === "/api/daily/finish") {
      return handleDailyFinish(request, env);
    }
    const roomMatch = /^\/api\/rooms\/([^/]+)(\/ticket)?$/.exec(url.pathname);
    if (roomMatch) {
      return roomMatch[2]
        ? handleTicket(request, env, roomMatch[1]!)
        : handleRoomLookup(request, env, roomMatch[1]!);
    }
    const wsMatch = /^\/ws\/([^/]+)$/.exec(url.pathname);
    if (wsMatch) {
      return handleSocket(request, env, wsMatch[1]!);
    }
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    // 정적 파일에 없는 주소만 여기로 온다. 짧은 방 주소면 방 셸, 아니면 404 페이지 (INFRA §2)
    const shortCode = /^\/([A-Za-z0-9]+)$/.exec(url.pathname)?.[1];
    if (shortCode && normalizeRoomCode(shortCode)) {
      return serveRoomShell(request, env);
    }
    const asset = await env.ASSETS.fetch(request);
    return asset.status === 404 ? serveNotFound(request, env) : asset;
  },

  /**
   * 하루 한 번 (wrangler.jsonc triggers): 90일 지난 판 기록(SPEC M7-21)과 오늘의 도전 기록(M10-9) 삭제
   * (개인정보처리방침 2절)
   */
  async scheduled(controller, env): Promise<void> {
    const removed = await purgeOldMatches(env.DB, controller.scheduledTime);
    const removedDaily = await purgeOldDaily(env.DB, controller.scheduledTime);
    console.log("purgeOldMatches", { removed, removedDaily });
  },
} satisfies ExportedHandler<Env>;

/**
 * GET /ws/:code[?room=<GameRoom ID>] (WebSocket) → GameRoom에 업그레이드 요청을 넘긴다 (ARCHITECTURE §9.3).
 * room이 있으면(티켓 응답의 roomId, M7-16) RoomHub를 거치지 않고 바로 넘긴다 — 재접속마다 전역 RoomHub를 두 번
 * 부르지 않게. 경로의 코드가 그 방 코드인지는 GameRoom이 첫 입장 때 RoomHub activate로 확인하고(M7-18),
 * 티켓이 방 ID에 묶여 있어 다른 방으로는 들어갈 수 없다. room이 없으면(구버전 탭) 코드로 RoomHub에서 찾는다.
 * 없는 코드도 404 대신 접속을 받고 첫 메시지에 거부한다. 404를 주면 조회 제한(Q34) 없이 코드가 있는지 알 수 있기 때문이다
 */
async function handleSocket(request: Request, env: Env, input: string): Promise<Response> {
  if (request.headers.get("Upgrade") !== "websocket") {
    return Response.json({ error: "upgrade_required" }, { status: 426 });
  }
  // RoomHub·GameRoom을 부르기 전에 막는다: 아무 코드로나 업그레이드를 보내도 DO 요청이 과금되지 않게 (SPEC Q75)
  if (!(await allowSocket(request, env))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const direct = new URL(request.url).searchParams.get("room");
  const roomId =
    direct === null
      ? ((await resolveRoom(env, input))?.roomId ?? null)
      : normalizeRoomCode(input) && direct;
  const id = roomId ? gameRoomId(env, roomId) : null;
  if (!id) return unknownRoomSocket();
  // 방 DO는 처음 접속한 사람 근처 지역에 만든다 (힌트는 처음 만들 때만 쓰인다, region.ts)
  return env.GAME_ROOM.get(id, {
    locationHint: roomRegion(request.cf as IncomingRequestCfProperties | undefined),
  }).fetch(request);
}

/** Next.js가 만든 404 페이지(out/404.html)를 404 상태로 돌려준다 */
async function serveNotFound(request: Request, env: Env): Promise<Response> {
  const page = await env.ASSETS.fetch(new Request(new URL("/404", request.url)));
  return new Response(page.body, { status: 404, headers: page.headers });
}

/**
 * 링크 미리보기 봇 (SPEC M10-50). 이 봇들만 정적 `/`의 두 언어 미리보기(OG)를 받는다.
 * 검색·광고 크롤러는 넣지 않는다: 언어를 모르면 `/en`으로 보내 내용이 있는 홈을 보게 한다
 */
const PREVIEW_BOT =
  /kakaotalk-scrap|kakaostory-og-reader|facebookexternalhit|twitterbot|slackbot|discordbot|telegrambot|linkedinbot|whatsapp|skypeuripreview|microsoftpreview|iframely|embedly/i;

/**
 * `/` → 고른 언어(쿠키) → 브라우저 언어(Accept-Language) 순으로 `/ko`·`/en`에 302 (SPEC M10-16·Q88).
 * 둘 다 없으면 링크 미리보기 봇에는 정적 `/`(두 언어 미리보기)를 그대로 주고, 그 밖(검색·광고 크롤러 등)은
 * x-default인 `/en`으로 보낸다 (SPEC M10-50·Q88: 정적 `/`는 글이 "hocade 한국어 English"뿐이라
 * 애드센스가 내용 없는 사이트로 본다). 요청마다 답이 다르므로 캐시하지 않는다
 */
async function redirectRoot(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return env.ASSETS.fetch(request);
  const locale = negotiateLocale({
    cookie: request.headers.get("Cookie"),
    acceptLanguage: request.headers.get("Accept-Language"),
  });
  if (!locale && PREVIEW_BOT.test(request.headers.get("User-Agent") ?? "")) {
    return env.ASSETS.fetch(request);
  }
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/${locale ?? FALLBACK_LOCALE}${url.search}`,
      "Cache-Control": "no-store",
      Vary: "Cookie, Accept-Language, User-Agent",
    },
  });
}

/** 방 셸(out/room.html)을 짧은 주소 그대로 돌려준다. 방 링크는 캐시·검색 노출하지 않는다 */
async function serveRoomShell(request: Request, env: Env): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL("/room", request.url), request));
  const res = new Response(shell.body, shell);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  return res;
}

const MAX_BODY = 4096;

/** FLAGS KV의 방 생성 킬 스위치 키. 값이 "off"면 막는다 (SPEC M7-3) */
const ROOM_CREATE_FLAG = "room_create";

const TicketRequestSchema = z.object({
  guestToken: z.string().max(1024),
  nickname: z.string().max(256),
});

const CreateRoomRequestSchema = z.object({ turnstileToken: z.string().min(1).max(2048) });

/**
 * POST /api/rooms { turnstileToken } → 201 { code }
 * 킬 스위치(M7-3) → IP당 분당 10회 제한(Q28) → Turnstile 확인 → RoomHub 코드 발급 순서.
 * 앞에서 막힌 요청은 뒤(Turnstile, RoomHub)를 부르지 않는다
 */
async function handleCreateRoom(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json(
      { error: "method_not_allowed" },
      { status: 405, headers: { Allow: "POST" } },
    );
  }
  if (!env.TURNSTILE_SECRET_KEY) {
    return Response.json({ error: "misconfigured" }, { status: 500 });
  }
  // 킬 스위치 (SPEC M7-3, INFRA §5): 요청 제한·Turnstile·RoomHub보다 먼저 봐서 막힌 요청은 아무것도 부르지 않는다.
  // 60초 캐시라 켜고 끈 값은 최대 1분 뒤에 반영된다
  if ((await env.FLAGS.get(ROOM_CREATE_FLAG, { cacheTtl: 60 })) === "off") {
    return Response.json({ error: "room_creation_paused" }, { status: 503 });
  }
  const ip = request.headers.get("CF-Connecting-IP");
  const { success } = await env.ROOM_CREATE_LIMITER.limit({ key: ip ?? "unknown" });
  if (!success) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) {
    return Response.json({ error: "too_large" }, { status: 413 });
  }
  const body = CreateRoomRequestSchema.safeParse(parseJson(text)).data;
  if (!body) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, body.turnstileToken, ip))) {
    return Response.json({ error: "turnstile_failed" }, { status: 403 });
  }
  const { code } = await env.ROOM_HUB.getByName(ROOM_HUB_NAME).create();
  // 이용 통계 (SPEC M7-2): 나라(Cloudflare가 IP에서 뽑은 두 글자), 화면 언어, 들어온 엣지(데이터센터 코드, M7-25)만.
  // IP는 넣지 않는다
  writeMetric(env.METRICS, {
    event: "room_create",
    country: typeof request.cf?.country === "string" ? request.cf.country : "XX",
    lang:
      negotiateLocale({
        cookie: request.headers.get("Cookie"),
        acceptLanguage: request.headers.get("Accept-Language"),
      }) ?? "unknown",
    colo: coloOf(request.cf?.colo),
  });
  return Response.json({ code }, { status: 201, headers: { "Cache-Control": "no-store" } });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * POST /api/guest { token? } → { token, guestId, exp }
 * 유효한 토큰을 보내면 같은 guestId로 다시 발급(30일 연장, SPEC Q31), 없거나 위조·만료면 새 guestId
 */
async function handleGuest(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json(
      { error: "method_not_allowed" },
      { status: 405, headers: { Allow: "POST" } },
    );
  }
  if (!env.AUTH_SECRET) {
    return Response.json({ error: "misconfigured" }, { status: 500 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) {
    return Response.json({ error: "too_large" }, { status: 413 });
  }
  const now = Date.now();
  const previous = readToken(text);
  const guestId =
    (previous && (await verifyGuestToken(env.AUTH_SECRET, previous, now))) || newGuestId();
  const issued = await issueGuestToken(env.AUTH_SECRET, guestId, now);
  return Response.json(issued, { headers: { "Cache-Control": "no-store" } });
}

function readToken(text: string): string | null {
  if (!text) return null;
  try {
    const body: unknown = JSON.parse(text);
    const token = (body as { token?: unknown } | null)?.token;
    return typeof token === "string" ? token : null;
  } catch {
    return null;
  }
}

/** GET /api/rooms/:code → 200 { code } | 404. 소문자 입력도 받는다. 인원·게임 정보는 M2-8 이후 */
async function handleRoomLookup(request: Request, env: Env, input: string): Promise<Response> {
  if (request.method !== "GET") {
    return Response.json(
      { error: "method_not_allowed" },
      { status: 405, headers: { Allow: "GET" } },
    );
  }
  if (!(await allowLookup(request, env))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const room = await resolveRoom(env, input);
  if (!room) {
    return Response.json({ error: "room_not_found" }, { status: 404 });
  }
  return Response.json({ code: room.code }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * 방 코드 추측 방지: 방 정보 조회·티켓 발급을 IP당 분당 60회로 제한 (SPEC Q34).
 * 성공·실패를 모두 센다. 실패만 세면 제한을 넘은 IP도 맞힌 코드에는 200을 받아 추측을 막지 못한다
 */
async function allowLookup(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
  return (await env.ROOM_LOOKUP_LIMITER.limit({ key: ip })).success;
}

/**
 * /ws 접속 제한: IP당 분당 60회, 조회 제한과 따로 센다 (SPEC Q75).
 * 운영에서는 Cloudflare 엣지가 CF-Connecting-IP를 늘 붙이고 클라이언트가 덮어쓸 수 없다. 헤더가 없는 것은
 * 로컬 개발·테스트뿐이라 세지 않는다 — Playwright는 WebSocket 요청에 헤더를 붙일 수 없어(context.route가
 * /ws를 타지 않는다), 하나로 묶으면 E2E 전체가 분당 60회에 걸린다
 */
async function allowSocket(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip) return true;
  return (await env.ROOM_SOCKET_LIMITER.limit({ key: ip })).success;
}

/** 문자열 → GameRoom ID. 형식이 틀렸거나 이 네임스페이스가 만든 ID가 아니면 null */
function gameRoomId(env: Env, roomId: string): DurableObjectId | null {
  try {
    return env.GAME_ROOM.idFromString(roomId);
  } catch {
    return null;
  }
}

/** GameRoom ID. 없거나 만료된 코드·형식이 틀린 코드면 null */
async function resolveRoom(
  env: Env,
  input: string,
): Promise<{ code: string; roomId: string } | null> {
  const code = normalizeRoomCode(input);
  const roomId = code && (await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code));
  return code && roomId ? { code, roomId } : null;
}

/**
 * POST /api/rooms/:code/ticket { guestToken, nickname } → { ticket, exp, roomId }
 * 게스트 토큰·닉네임·방 코드를 확인하고 60초짜리 접속 티켓을 준다 (ARCHITECTURE §9.3).
 * 정원·강퇴 여부는 GameRoom이 hello 때 판단한다
 */
async function handleTicket(request: Request, env: Env, input: string): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json(
      { error: "method_not_allowed" },
      { status: 405, headers: { Allow: "POST" } },
    );
  }
  if (!env.AUTH_SECRET) {
    return Response.json({ error: "misconfigured" }, { status: 500 });
  }
  if (!(await allowLookup(request, env))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }
  const text = await request.text();
  if (text.length > MAX_BODY) {
    return Response.json({ error: "too_large" }, { status: 413 });
  }
  const body = TicketRequestSchema.safeParse(parseJson(text)).data;
  if (!body) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  const now = Date.now();
  const guestId = await verifyGuestToken(env.AUTH_SECRET, body.guestToken, now);
  if (!guestId) {
    return Response.json({ error: "bad_guest_token" }, { status: 401 });
  }
  const nick = checkNickname(body.nickname);
  if (!nick.ok) {
    return Response.json({ error: "bad_nickname", reason: nick.reason }, { status: 400 });
  }
  const room = await resolveRoom(env, input);
  if (!room) {
    return Response.json({ error: "room_not_found" }, { status: 404 });
  }
  const issued = await issueTicket(
    env.AUTH_SECRET,
    { playerId: guestId, kind: "guest", nickname: nick.nickname },
    room.roomId,
    now,
  );
  // roomId: 브라우저가 /ws/:code?room=으로 RoomHub를 거치지 않고 붙는다 (M7-16). 티켓 안에도 들어 있는 값이다
  return Response.json(
    { ...issued, roomId: room.roomId },
    { headers: { "Cache-Control": "no-store" } },
  );
}
