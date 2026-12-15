// M7-2: 이용 통계 한 줄의 칸 배치 (INFRA §7 "이용 통계 데이터셋" 표와 같아야 한다)
import { describe, expect, it, vi } from "vitest";
import { coloKinds, toDataPoint, writeMetric } from "../metrics";

const ID = "20261202045701-Xk3f9a";

describe("toDataPoint", () => {
  it("방 생성: 나라·언어·엣지, double1은 1", () => {
    expect(toDataPoint({ event: "room_create", country: "KR", lang: "ko", colo: "LAX" })).toEqual({
      indexes: ["room_create"],
      blobs: ["room_create", "KR", "ko", "LAX"],
      doubles: [1],
    });
  });

  it("경기 시작·끝: 인원, 라운드 수, blob5는 판 ID. 시작만 blob2에 엣지 종류", () => {
    expect(
      toDataPoint({ event: "match_start", players: 4, rounds: 3, matchId: ID, colos: "HKG,LAX" }),
    ).toEqual({
      indexes: ["match_start"],
      blobs: ["match_start", "HKG,LAX", "", "", ID],
      doubles: [4, 3],
    });
    expect(toDataPoint({ event: "match_end", players: 3, rounds: 3, matchId: ID })).toEqual({
      indexes: ["match_end"],
      blobs: ["match_end", "", "", "", ID],
      doubles: [3, 3],
    });
  });

  it("라운드 완료: 게임·난이도, 인원·라운드 번호, blob5는 판 ID", () => {
    expect(
      toDataPoint({
        event: "round_end",
        gameId: "gugudan",
        difficulty: "hard",
        players: 5,
        round: 2,
        matchId: ID,
      }),
    ).toEqual({
      indexes: ["round_end"],
      blobs: ["round_end", "gugudan", "hard", "", ID],
      doubles: [5, 2],
    });
  });

  it("자리 빠짐: 페이즈·이유·게임·판 ID, double1은 1·double2는 라운드 번호", () => {
    expect(
      toDataPoint({
        event: "seat_left",
        phase: "playing",
        reason: "grace",
        gameId: "maze",
        round: 2,
        matchId: ID,
      }),
    ).toEqual({
      indexes: ["seat_left"],
      blobs: ["seat_left", "playing", "grace", "maze", ID],
      doubles: [1, 2],
    });
  });
});

describe("coloKinds", () => {
  it("모르는 엣지를 빼고 중복 없이 정렬해 잇는다 (SPEC M7-25)", () => {
    expect(coloKinds(["LAX", "HKG", "LAX"])).toBe("HKG,LAX");
    expect(coloKinds(["ICN", "", "ICN"])).toBe("ICN");
    expect(coloKinds(["", ""])).toBe("");
    expect(coloKinds([])).toBe("");
  });
});

describe("writeMetric", () => {
  it("데이터셋에 한 줄 쓴다", () => {
    const writeDataPoint = vi.fn();
    writeMetric(
      { writeDataPoint },
      { event: "match_start", players: 2, rounds: 1, matchId: ID, colos: "" },
    );
    expect(writeDataPoint).toHaveBeenCalledWith({
      indexes: ["match_start"],
      blobs: ["match_start", "", "", "", ID],
      doubles: [2, 1],
    });
  });

  it("바인딩이 없거나 쓰기가 던져도 던지지 않는다 (게임 진행이 통계보다 중요하다)", () => {
    expect(() =>
      writeMetric(undefined, {
        event: "match_start",
        players: 2,
        rounds: 1,
        matchId: ID,
        colos: "",
      }),
    ).not.toThrow();
    const writeDataPoint = vi.fn(() => {
      throw new Error("down");
    });
    expect(() =>
      writeMetric(
        { writeDataPoint },
        { event: "match_start", players: 2, rounds: 1, matchId: ID, colos: "" },
      ),
    ).not.toThrow();
  });
});
