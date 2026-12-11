// HMAC 서명 토큰 (ARCHITECTURE §9.2·§9.3). 게스트 토큰(M2-2)·접속 티켓(M2-6)·오늘의 도전 판(M10-9)이 같은 키(AUTH_SECRET)를 쓰고,
// 서명 내용에 용도(p)를 넣어 서로 바꿔 쓸 수 없게 한다. 형식: base64url(JSON) + "." + base64url(HMAC-SHA256)
import { PlayerIdSchema } from "@hocade/shared";
import { z } from "zod";

export type TokenPurpose = "guest" | "ticket" | "daily";

const enc = new TextEncoder();
const dec = new TextDecoder();

function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

function toB64url(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of view) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

export async function signToken(
  secret: string,
  purpose: TokenPurpose,
  payload: object,
): Promise<string> {
  const body = toB64url(enc.encode(JSON.stringify({ ...payload, p: purpose })));
  const sig = await crypto.subtle.sign("HMAC", await importKey(secret), enc.encode(body));
  return `${body}.${toB64url(sig)}`;
}

/** 서명과 용도가 맞으면 내용을 돌려준다. 만료 검사는 호출하는 쪽에서 한다 */
export async function verifyToken(
  secret: string,
  purpose: TokenPurpose,
  token: string,
): Promise<unknown> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sigText] = parts as [string, string];
  const sig = fromB64url(sigText);
  const bodyBytes = fromB64url(body);
  if (!sig || !bodyBytes || body.length === 0) return null;
  const ok = await crypto.subtle.verify("HMAC", await importKey(secret), sig, enc.encode(body));
  if (!ok) return null;
  try {
    const data: unknown = JSON.parse(dec.decode(bodyBytes));
    if (typeof data !== "object" || data === null || (data as { p?: unknown }).p !== purpose)
      return null;
    return data;
  } catch {
    return null;
  }
}

// ── 게스트 토큰 ────────────────────────────────────────

/** 게스트 토큰 수명. 방문할 때마다 다시 발급해 연장한다 (SPEC Q31) */
export const GUEST_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const GuestPayloadSchema = z.object({ gid: PlayerIdSchema, exp: z.number() });

export function newGuestId(): string {
  return `g_${toB64url(crypto.getRandomValues(new Uint8Array(16)))}`;
}

export async function issueGuestToken(
  secret: string,
  guestId: string,
  now: number,
): Promise<{ token: string; guestId: string; exp: number }> {
  const exp = now + GUEST_TOKEN_TTL_MS;
  return { token: await signToken(secret, "guest", { gid: guestId, exp }), guestId, exp };
}

/** 유효한 게스트 토큰이면 guestId, 아니면 null. exp 시각부터는 만료 */
export async function verifyGuestToken(
  secret: string,
  token: string,
  now: number,
): Promise<string | null> {
  const parsed = GuestPayloadSchema.safeParse(await verifyToken(secret, "guest", token));
  if (!parsed.success || now >= parsed.data.exp) return null;
  return parsed.data.gid;
}

// ── 접속 티켓 (ARCHITECTURE §9.3) ───────────────────────

/** 티켓 수명. 받은 즉시 WebSocket hello에 쓰는 일회성 증명이라 짧게 둔다 */
export const TICKET_TTL_MS = 60 * 1000;

/** GameRoom이 아는 플레이어 신원 (ARCHITECTURE §9.1). 1단계는 guest만 */
export interface TicketIdentity {
  playerId: string;
  kind: "guest";
  nickname: string;
}

const TicketPayloadSchema = z.object({
  pid: PlayerIdSchema,
  kind: z.literal("guest"),
  nick: z.string().min(1).max(64),
  rid: z.string().min(1).max(128),
  exp: z.number(),
});

export async function issueTicket(
  secret: string,
  identity: TicketIdentity,
  roomId: string,
  now: number,
): Promise<{ ticket: string; exp: number }> {
  const exp = now + TICKET_TTL_MS;
  const payload = {
    pid: identity.playerId,
    kind: identity.kind,
    nick: identity.nickname,
    rid: roomId,
    exp,
  };
  return { ticket: await signToken(secret, "ticket", payload), exp };
}

/** 서명·만료·방 ID가 맞으면 신원, 아니면 null. exp 시각부터는 만료 */
export async function verifyTicket(
  secret: string,
  ticket: string,
  roomId: string,
  now: number,
): Promise<TicketIdentity | null> {
  const parsed = TicketPayloadSchema.safeParse(await verifyToken(secret, "ticket", ticket));
  if (!parsed.success) return null;
  const { pid, kind, nick, rid, exp } = parsed.data;
  if (rid !== roomId || now >= exp) return null;
  return { playerId: pid, kind, nickname: nick };
}
