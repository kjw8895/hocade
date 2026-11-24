import { describe, expect, it } from "vitest";
import * as shared from "./index";

describe("@hocade/shared", () => {
  it("패키지를 불러올 수 있다", () => {
    expect(shared).toBeTypeOf("object");
  });
});
