// hello 전 연결의 거부 규칙. GameRoom과 Worker(없는 방 코드)가 함께 써서, 응답만 보고 방 코드가 있는지 알 수 없게 한다
import { PROTOCOL_VERSION, parseClientMsg, type ErrorCode, type ServerMsg } from "@hocade/shared";

/** 거부할 때 닫는 코드 (RFC 6455 policy violation) */
export const REJECT_CLOSE_CODE = 1008;

/** 접속 뒤 이 시간 안에 유효한 hello가 없으면 badTicket으로 닫는다 (SPEC Q77, M7-17) */
export const HELLO_TIMEOUT_MS = 10_000;

/** JSON·스키마가 틀리면 badMessage, 그 밖(hello가 아니거나 티켓이 틀림)은 badTicket */
export function rejectionFor(raw: unknown): ErrorCode {
  return parseClientMsg(raw) ? "badTicket" : "badMessage";
}

export function sendMsg(ws: WebSocket, msg: ServerMsg): void {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // 이미 닫히는 중인 연결
  }
}

/**
 * 프로토콜 버전이 다른 클라이언트: 새로고침을 안내하고 닫는다. 메시지 모양이 바뀐 배포 직후 열려 있던
 * 예전 탭이 조용히 못 움직이지 않게 한다 (ADR-23에서 입력 모양이 바뀜)
 */
export function rejectOldClient(ws: WebSocket): void {
  sendMsg(ws, { t: "upgradeRequired", minBuild: String(PROTOCOL_VERSION) });
  try {
    ws.close(REJECT_CLOSE_CODE, "upgradeRequired");
  } catch {
    // 이미 닫힌 연결
  }
}

/** error를 보내고 연결을 닫는다 */
export function reject(ws: WebSocket, code: ErrorCode): void {
  sendMsg(ws, { t: "error", code });
  try {
    ws.close(REJECT_CLOSE_CODE, code);
  } catch {
    // 이미 닫힌 연결
  }
}

/**
 * 없는 방 코드로 온 접속. 있는 방과 똑같이 업그레이드를 받고, 첫 메시지에 거부한다.
 * 유효한 티켓은 있는 방에서만 발급되므로(요청 제한 Q34) 이 연결은 항상 거부된다.
 * 아무 메시지도 없으면 있는 방과 같이 HELLO_TIMEOUT_MS 뒤에 badTicket으로 닫는다 (M7-17)
 */
export function unknownRoomSocket(): Response {
  const pair = new WebSocketPair();
  const server = pair[1];
  server.accept();
  const timer = setTimeout(() => reject(server, "badTicket"), HELLO_TIMEOUT_MS);
  server.addEventListener("message", (event) => {
    clearTimeout(timer);
    reject(server, rejectionFor(event.data));
  });
  server.addEventListener("close", () => clearTimeout(timer));
  return new Response(null, { status: 101, webSocket: pair[0] });
}
