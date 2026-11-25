import { normalizeRoomCode } from "@hocade/shared";
import { ROOM_HUB_NAME } from "./RoomHub";
import { issueGuestToken, newGuestId, verifyGuestToken } from "./token";

export { GameRoom } from "./room/GameRoom";
export { RoomHub } from "./RoomHub";

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return Response.json({ ok: true });
    }
    if (url.pathname === "/api/guest") {
      return handleGuest(request, env);
    }
    const roomMatch = /^\/api\/rooms\/([^/]+)$/.exec(url.pathname);
    if (roomMatch) {
      return handleRoomLookup(request, env, roomMatch[1]!);
    }
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/ws/")) {
      return Response.json({ error: "not_found" }, { status: 404 });
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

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
  if (text.length > 4096) {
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
  const code = normalizeRoomCode(input);
  const roomId = code && (await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code));
  if (!code || !roomId) {
    return Response.json({ error: "room_not_found" }, { status: 404 });
  }
  return Response.json({ code }, { headers: { "Cache-Control": "no-store" } });
}
