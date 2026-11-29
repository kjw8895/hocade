// 넷코드 (ARCHITECTURE §7, §11.1): 나·허수아비 예측, 상대 과거 상태, 입력 전송
export { latchButtons, predictWorld } from "./predict";
export type { TickInput } from "./predict";
export { createRealtimeNet } from "./realtimeNet";
export type { RealtimeNet, RealtimeNetOptions, SnapIn } from "./realtimeNet";
export { createLaneNet } from "./laneNet";
export type { LaneNet, LaneNetOptions } from "./laneNet";
export { createStageNet, previewSnapshot, previewsStage } from "./stageNet";
export type { StageNet } from "./stageNet";
