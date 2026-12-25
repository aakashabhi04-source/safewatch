import { describe, it, expect } from "vitest";
import { parse } from "../lib/router";
import { isNetworkError } from "../lib/backend/net";

describe("router", () => {
  it("parses pages, alerts and guidance sections", () => {
    expect(parse("#check")).toEqual({ name: "check" });
    expect(parse("#alert-abc")).toEqual({ name: "alert", param: "abc" });
    expect(parse("#guidance/threat")).toEqual({ name: "guidance", param: "threat" });
    expect(parse("")).toEqual({ name: "dashboard" });
  });
  it("does not treat Supabase auth redirects as pages", () => {
    expect(parse("#access_token=x&expires_in=3600&refresh_token=y&token_type=bearer&type=signup").name).toBe("auth");
    expect(parse("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid").name).toBe("auth");
  });
});

describe("isNetworkError", () => {
  it("recognises fetch failures from each browser and supabase-js", () => {
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(isNetworkError({ message: "TypeError: Failed to fetch", details: "", hint: "", code: "" })).toBe(true);
    expect(isNetworkError(Object.assign(new Error("x"), { name: "AuthRetryableFetchError" }))).toBe(true);
  });
  it("ignores errors the server sent back", () => {
    expect(isNetworkError(new Error("new row violates row-level security policy"))).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
