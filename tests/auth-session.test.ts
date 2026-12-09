import { afterEach, describe, expect, it } from "vitest";
import {
  AuthConfigError,
  getAuthSecret,
  hashPassword,
  SESSION_TTL_MS,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth-session";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("auth-session cryptography & token verification", () => {
  describe("scryptSync password hashing & timingSafeEqual verification", () => {
    it("hashes with random salt and verifies valid vs invalid passwords", () => {
      const hash1 = hashPassword("OrganiseDemo!2026");
      const hash2 = hashPassword("OrganiseDemo!2026");

      expect(hash1).not.toBe(hash2); // distinct random 16-byte salts
      expect(hash1.split(":")).toHaveLength(2);
      expect(verifyPassword("OrganiseDemo!2026", hash1)).toBe(true);
      expect(verifyPassword("OrganiseDemo!2026", hash2)).toBe(true);
      expect(verifyPassword("WrongPassword!2026", hash1)).toBe(false);
      expect(verifyPassword("", hash1)).toBe(false);
    });

    it("rejects malformed stored hashes safely", () => {
      expect(verifyPassword("secret", "")).toBe(false);
      expect(verifyPassword("secret", "no-colon-separator")).toBe(false);
      expect(verifyPassword("secret", "salt:not-valid-hex!")).toBe(false);
      expect(verifyPassword("secret", "salt:abcd")).toBe(false); // wrong derived length
    });
  });

  describe("HMAC session cookie signing & verification", () => {
    const secret = "test-super-secret-at-least-32-chars-long";
    const user = { userId: 7, email: "demo@organise.app", name: "Demo Organizer" };

    it("signs and verifies a valid token", () => {
      const now = 1_700_000_000_000;
      const token = signSessionToken(user, { secret, nowMs: now });
      const verified = verifySessionToken(token, {
        secret,
        nowMs: now + 1000,
      });

      expect(verified).toEqual({
        userId: 7,
        email: "demo@organise.app",
        name: "Demo Organizer",
        exp: now + SESSION_TTL_MS,
      });
    });

    it("rejects tampered signatures and tampered payloads", () => {
      const now = 1_700_000_000_000;
      const token = signSessionToken(user, { secret, nowMs: now });
      const [payloadB64, sigB64] = token.split(".");

      // Tamper signature character
      const flippedChar = sigB64.startsWith("A") ? "B" : "A";
      const tamperedSigToken = `${payloadB64}.${flippedChar}${sigB64.slice(1)}`;
      expect(verifySessionToken(tamperedSigToken, { secret, nowMs: now })).toBeNull();

      // Tamper payload (elevate userId) while reusing original signature
      const forgedPayload = Buffer.from(
        JSON.stringify({ ...user, userId: 999, exp: now + SESSION_TTL_MS }),
        "utf8",
      ).toString("base64url");
      expect(
        verifySessionToken(`${forgedPayload}.${sigB64}`, { secret, nowMs: now }),
      ).toBeNull();

      // Wrong secret
      expect(
        verifySessionToken(token, { secret: "different-secret", nowMs: now }),
      ).toBeNull();
    });

    it("rejects expired tokens and malformed token strings", () => {
      const now = 1_700_000_000_000;
      const token = signSessionToken(user, {
        secret,
        nowMs: now,
        ttlMs: 60_000,
      });

      expect(
        verifySessionToken(token, { secret, nowMs: now + 59_999 }),
      ).not.toBeNull();
      expect(
        verifySessionToken(token, { secret, nowMs: now + 60_000 }),
      ).toBeNull();
      expect(
        verifySessionToken(token, { secret, nowMs: now + 120_000 }),
      ).toBeNull();

      expect(verifySessionToken("", { secret })).toBeNull();
      expect(verifySessionToken("onlyonepart", { secret })).toBeNull();
      expect(verifySessionToken("a.b.c", { secret })).toBeNull();
    });
  });

  describe("production AUTH_SECRET fail-closed check", () => {
    it("throws AuthConfigError when AUTH_SECRET is missing in NODE_ENV === 'production'", () => {
      delete process.env.AUTH_SECRET;
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";

      expect(() => getAuthSecret()).toThrow(AuthConfigError);
      expect(() =>
        signSessionToken({ userId: 1, email: "a@b.com", name: "A" }),
      ).toThrow(AuthConfigError);
    });

    it("uses configured AUTH_SECRET even in production", () => {
      process.env.AUTH_SECRET = "prod-secret-value-1234567890123456";
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";

      const token = signSessionToken({ userId: 1, email: "a@b.com", name: "A" });
      expect(verifySessionToken(token)?.userId).toBe(1);
    });
  });
});
