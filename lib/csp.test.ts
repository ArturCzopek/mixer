import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

describe("contentSecurityPolicy", () => {
  it("allows only nonced or own scripts and the realtime origin", () => {
    const csp = contentSecurityPolicy("abc", {
      supabaseUrl: "https://project.supabase.co",
      dev: false,
    });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'wasm-unsafe-eval';");
    expect(csp).toContain(
      "connect-src 'self' https://project.supabase.co wss://project.supabase.co;",
    );
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it("works without Supabase env and allows eval only in dev", () => {
    expect(contentSecurityPolicy("abc", { dev: false })).toContain(
      "connect-src 'self';",
    );
    expect(contentSecurityPolicy("abc", { dev: true })).toContain(
      "'unsafe-eval'",
    );
  });
});
