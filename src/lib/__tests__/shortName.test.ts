import { describe, expect, it } from "vitest";
import { shortName } from "../shortName.ts";

describe("shortName", () => {
  it("keeps short names and the last word of long ones", () => {
    expect(shortName("Trung Anh")).toBe("Trung Anh");
    expect(shortName("Lê Đăng Trung Anh")).toBe("L.Đ.Trung Anh");
    expect(shortName("Nguyễn Thị Phương Linh")).toBe("N.T.P.Linh");
    expect(shortName("MaximilianAlexander")).toBe("MaximilianAlexander");
    expect(shortName("  ")).toBe("");
  });
});
