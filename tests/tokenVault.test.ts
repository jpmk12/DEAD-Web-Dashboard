import { describe, it, expect, beforeAll } from "vitest";

beforeAll(() => { process.env.AUTH_SECRET = "test-secret-for-the-vault"; });

describe("tokenVault", () => {
  it("seals and opens a refresh token for the same account only", async () => {
    const { sealRefreshToken, openRefreshToken } = await import("@/lib/tokenVault");
    const sealed = await sealRefreshToken("1//refresh-abc", "me@example.com");
    expect(sealed).not.toContain("refresh-abc");
    expect(await openRefreshToken(sealed, "me@example.com")).toBe("1//refresh-abc");
    expect(await openRefreshToken(sealed, "someone@example.com")).toBeNull();
    expect(await openRefreshToken("garbage", "me@example.com")).toBeNull();
  });
});
