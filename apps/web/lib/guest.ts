// 게스트 신원 (ARCHITECTURE §9.2). 토큰은 localStorage에 두고, 방문할 때 하루가 지났으면 서버에서 다시 받아 30일 연장한다 (SPEC Q31)

export interface GuestSession {
  token: string;
  guestId: string;
  /** 서버가 정한 만료 시각 (ms) */
  exp: number;
  /** 이 브라우저가 받은 시각 (ms). 갱신 주기 판단용 */
  savedAt: number;
}

export const GUEST_STORAGE_KEY = "hocade.guest";
/** 받은 지 이만큼 지나면 다시 받는다 */
export const GUEST_RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

interface Deps {
  fetch: typeof fetch;
  storage: Pick<Storage, "getItem" | "setItem">;
  now: () => number;
}

function browserDeps(): Deps {
  return { fetch: (...args) => fetch(...args), storage: localStorage, now: () => Date.now() };
}

export function readGuest(storage: Deps["storage"]): GuestSession | null {
  try {
    const raw = storage.getItem(GUEST_STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<GuestSession>;
    if (
      typeof v.token === "string" &&
      typeof v.guestId === "string" &&
      typeof v.exp === "number" &&
      typeof v.savedAt === "number"
    ) {
      return v as GuestSession;
    }
  } catch {
    // 깨진 값이면 새로 받는다
  }
  return null;
}

let pending: Promise<GuestSession> | null = null;

/**
 * 유효한 게스트 세션을 돌려준다. 저장된 것이 없거나 하루가 지났으면 서버에서 받는다.
 * 서버에 닿지 못해도 저장된 토큰이 아직 유효하면 그것을 쓴다
 */
export function ensureGuest(deps: Deps = browserDeps()): Promise<GuestSession> {
  // 같은 페이지에서 여러 곳이 동시에 불러도 요청은 하나만
  pending ??= fetchGuest(deps).finally(() => {
    pending = null;
  });
  return pending;
}

async function fetchGuest({ fetch, storage, now }: Deps): Promise<GuestSession> {
  const stored = readGuest(storage);
  const t = now();
  if (stored && stored.exp > t && t - stored.savedAt < GUEST_RENEW_AFTER_MS) return stored;

  try {
    const res = await fetch("/api/guest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(stored ? { token: stored.token } : {}),
    });
    if (!res.ok) throw new Error(`guest ${res.status}`);
    const body = (await res.json()) as { token: string; guestId: string; exp: number };
    const session: GuestSession = {
      token: body.token,
      guestId: body.guestId,
      exp: body.exp,
      savedAt: t,
    };
    storage.setItem(GUEST_STORAGE_KEY, JSON.stringify(session));
    return session;
  } catch (err) {
    if (stored && stored.exp > t) return stored;
    throw err;
  }
}
