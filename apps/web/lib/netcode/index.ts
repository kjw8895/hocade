// 넷코드 (ARCHITECTURE §7, §11.1): 나·입력 없는 사물 예측, 상대 과거 상태, 입력 전송
export { latchButtons, predictWorld } from "./predict";
export type { TickInput } from "./predict";
export { createRealtimeNet } from "./realtimeNet";
export type { RealtimeNet, RealtimeNetOptions, SnapIn } from "./realtimeNet";
export { createLaneNet } from "./laneNet";
export type { LaneNet, LaneNetOptions } from "./laneNet";
export { createStageNet, previewSnapshot } from "./stageNet";
export type { StageNet } from "./stageNet";
export { createBoardNet } from "./boardNet";
export type { BoardIn, BoardNet, BoardNetOptions } from "./boardNet";
export { createStageSink } from "./stageSink";
export type { StageMsg, StageSink } from "./stageSink";
