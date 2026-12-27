import { describe, expect, it } from "vitest";
import { BRAND } from "./brand";

describe("brand", () => {
  it("has a default name when NEXT_PUBLIC_APP_NAME is unset", () => {
    expect(BRAND.name).toBe("Life Dashboard");
  });
});
