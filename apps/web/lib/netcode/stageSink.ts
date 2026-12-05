// 게임 화면으로 바로 가는 서버 메시지 자리 (ARCHITECTURE §11.2). 한 무대형·각자 진행형 스냅샷(snap)과
// 판형 공유 판(board, SPEC M5-85)은 자주 오는 값이라 Zustand store(React state)를 거치지 않고, RoomSession이 받아
// GameStage가 꽂아 둔 함수로 바로 넘긴다.
// board는 마지막 것을 들고 있다가 함수를 꽂는 순간 한 번 넘긴다: 경기 중 재접속하면 서버가 round 바로 뒤에 지금 판을 보내는데,
// 그때는 아직 GameStage가 마운트되기 전이라 그냥 넘기면 버려진다 (snap은 틱마다 다시 오므로 들고 있지 않는다).
// 들고 있던 판은 새 라운드가 시작될 때(round 메시지) RoomSession이 clear()로 버린다. 버리지 않으면 다음 경기의
// 같은 라운드 번호에 지난 경기의 판이 들어간다 (boardNet은 라운드 번호로만 거른다)
import type { BoardIn } from "./boardNet";
import type { SnapIn } from "./realtimeNet";

export type StageMsg = ({ t: "snap" } & SnapIn) | ({ t: "board" } & BoardIn);

export interface StageSink {
  push(msg: StageMsg): void;
  /** 받을 함수를 꽂는다. 뗄 때는 돌려받은 함수를 부른다 */
  listen(fn: (msg: StageMsg) => void): () => void;
  /** 들고 있던 판을 버린다. 새 라운드가 시작될 때 (지난 라운드·지난 경기의 판이 새 화면에 들어가지 않게) */
  clear(): void;
}

export function createStageSink(): StageSink {
  let fn: ((msg: StageMsg) => void) | null = null;
  let lastBoard: StageMsg | null = null;
  return {
    push(msg) {
      if (msg.t === "board") lastBoard = msg;
      fn?.(msg);
    },
    listen(next) {
      fn = next;
      if (lastBoard) next(lastBoard);
      return () => {
        if (fn === next) fn = null;
      };
    },
    clear() {
      lastBoard = null;
    },
  };
}
