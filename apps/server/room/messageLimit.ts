// 연결당 메시지 크기·빈도 제한 (SPEC Q76, M7-5). 넘으면 GameRoom이 badMessage를 보내고 연결을 닫는다.
// 받은 메시지마다 DO 요청이 과금되고(20:1), 메시지가 이어지는 동안 DO가 잠들지 못해 실행 시간도 과금된다.
// 정상 클라이언트는 초당 20개 + ping이고 lane 따라잡기도 한 틱에 최대 5메시지라 이 한도에 닿지 않는다

/** 메시지 하나의 최대 길이 (문자 수, 바이너리는 바이트 수). 가장 큰 정상 메시지는 hello (티켓 ≤ 2048자) */
export const MAX_MESSAGE_CHARS = 8192;

/** 연결 하나가 windowMs 안에 보낼 수 있는 메시지 수 */
export const MESSAGE_LIMIT = { count: 120, windowMs: 2000 } as const;

export function messageSize(raw: string | ArrayBuffer): number {
  return typeof raw === "string" ? raw.length : raw.byteLength;
}

/**
 * 연결(WebSocket)마다 고정 창으로 메시지 수를 센다. 메모리에만 둔다 (lobby.ReactionLimiter와 같다):
 * DO가 잠드는 건 메시지가 없을 때라 깨어나며 비워져도 제한에 영향이 없다
 */
export class MessageLimiter {
  private readonly windows = new WeakMap<object, { start: number; count: number }>();

  allow(conn: object, now: number): boolean {
    let w = this.windows.get(conn);
    if (!w || now - w.start >= MESSAGE_LIMIT.windowMs) {
      w = { start: now, count: 0 };
      this.windows.set(conn, w);
    }
    w.count += 1;
    return w.count <= MESSAGE_LIMIT.count;
  }
}
