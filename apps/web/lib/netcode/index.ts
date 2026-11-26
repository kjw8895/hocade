// 넷코드 (ARCHITECTURE §7, §11.1): 스냅샷 버퍼·보간, 내 캐릭터 예측, 입력 전송
export { createSnapshotBuffer } from "./interpolate";
export type { Pending, SnapshotBuffer } from "./interpolate";
export { createInputLog, replayInput } from "./predict";
export type { InputLog, SentInput } from "./predict";
export { createRealtimeNet } from "./realtimeNet";
export type { RealtimeNet, RealtimeNetOptions } from "./realtimeNet";
