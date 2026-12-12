// 연결당 메시지 크기·빈도 제한 (SPEC Q76, M7-5). 넘으면 GameRoom이 badMessage를 보내고 연결을 닫는다.
// 받은 메시지마다 DO 요청이 과금되고(20:1), 메시지가 이어지는 동안 DO가 잠들지 못해 실행 시간도 과금된다.
// 정상 클라이언트는 초당 20개 + ping이고, 각자 진행형은 전송 빈도(snapshotRate)만큼 보낸다. 밀린 걸음 따라잡기는 12걸음씩 묶어
// 한 번에 최대 5메시지다. 한도를 넘는 정상 경우는 네트워크가 막혔다 풀려 쌓인 메시지가 한꺼번에 도착할 때라
// 한도를 평소 양의 3배로 둔다. 그래서 한도는 지금 라운드 게임의 전송 빈도에 맞춘다 (messageLimitFor, M5-105)

/** 메시지 하나의 최대 길이 (문자 수, 바이너리는 바이트 수). 가장 큰 정상 메시지는 hello (티켓 ≤ 2048자) */
export const MAX_MESSAGE_CHARS = 8192;

/** 연결 하나가 windowMs 안에 보낼 수 있는 메시지 수 (기본. 각자 진행형 라운드는 messageLimitFor) */
export const MESSAGE_LIMIT = { count: 120, windowMs: 2000 } as const;

/** 창 한도 = 창 안에 평소 보내는 메시지 수의 몇 배인가. 기본 한도 120은 20Hz의 3배다 */
export const MESSAGE_LIMIT_HEADROOM = 3;

/**
 * 지금 라운드 게임의 전송 빈도(초당 메시지, 각자 진행형의 snapshotRate)에 맞춘 창 한도.
 * 빈도 × 창(2초) × 3, 기본 한도보다 작지 않다. 20Hz → 120 (기본과 같다), 30Hz → 180, 60Hz → 360 (SPEC Q76, M5-105)
 */
export function messageLimitFor(rate: number | undefined): number {
  if (rate === undefined || !(rate > 0)) return MESSAGE_LIMIT.count;
  const perWindow = (rate * MESSAGE_LIMIT.windowMs) / 1000;
  return Math.max(MESSAGE_LIMIT.count, Math.ceil(MESSAGE_LIMIT_HEADROOM * perWindow));
}

export function messageSize(raw: string | ArrayBuffer): number {
  return typeof raw === "string" ? raw.length : raw.byteLength;
}

/**
 * 연결(WebSocket)마다 고정 창으로 메시지 수를 센다. 메모리에만 둔다 (lobby.ReactionLimiter와 같다):
 * DO가 잠드는 건 메시지가 없을 때라 깨어나며 비워져도 제한에 영향이 없다
 */
export class MessageLimiter {
  private readonly windows = new WeakMap<object, { start: number; count: number }>();

  allow(conn: object, now: number, count: number = MESSAGE_LIMIT.count): boolean {
    let w = this.windows.get(conn);
    if (!w || now - w.start >= MESSAGE_LIMIT.windowMs) {
      w = { start: now, count: 0 };
      this.windows.set(conn, w);
    }
    w.count += 1;
    return w.count <= count;
  }
}
