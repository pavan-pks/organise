import crypto from "node:crypto";
import { cookies } from "next/headers";

export const SESSION_COOKIE_NAME = "organise_session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  userId: number;
  email: string;
  name: string;
  exp: number;
}

export class AuthConfigError extends Error {
  constructor(
    message = "AUTH_SECRET is not configured. Set AUTH_SECRET in production.",
  ) {
    super(message);
    this.name = "AuthConfigError";
  }
}

export class UnauthorizedError extends Error {
  constructor(message = "Authentication required.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

type GlobalAuthCache = typeof globalThis & {
  __organiseDevAuthSecret?: string;
};

const globalForAuth = globalThis as GlobalAuthCache;

export function getAuthSecret(overrideSecret?: string): string {
  const trimmedOverride = overrideSecret?.trim();
  if (trimmedOverride && trimmedOverride.length > 0) {
    return trimmedOverride;
  }

  const envSecret = process.env.AUTH_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    return envSecret;
  }

  if (process.env.NODE_ENV === "production") {
    throw new AuthConfigError();
  }

  if (!globalForAuth.__organiseDevAuthSecret) {
    globalForAuth.__organiseDevAuthSecret = crypto
      .randomBytes(32)
      .toString("hex");
  }

  return globalForAuth.__organiseDevAuthSecret;
}

export function hashPassword(password: string): string {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password must be a non-empty string.");
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derivedKey = crypto.scryptSync(password, salt, 64);
  return `${salt}:${derivedKey.toString("hex")}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (
    typeof password !== "string" ||
    typeof storedHash !== "string" ||
    password.length === 0
  ) {
    return false;
  }

  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }

  const [salt, hashHex] = parts;
  if (!salt || !hashHex || !/^[0-9a-fA-F]+$/.test(hashHex)) {
    return false;
  }

  try {
    const expectedBuffer = Buffer.from(hashHex, "hex");
    if (expectedBuffer.length !== 64) {
      return false;
    }

    const derivedBuffer = crypto.scryptSync(password, salt, 64);
    if (derivedBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(derivedBuffer, expectedBuffer);
  } catch {
    return false;
  }
}

export interface SignSessionOptions {
  secret?: string;
  nowMs?: number;
  ttlMs?: number;
}

export interface VerifySessionOptions {
  secret?: string;
  nowMs?: number;
}

export function signSessionToken(
  user: Omit<SessionUser, "exp">,
  options?: SignSessionOptions,
): string {
  const secret = getAuthSecret(options?.secret);
  const nowMs = options?.nowMs ?? Date.now();
  const ttlMs = options?.ttlMs ?? SESSION_TTL_MS;

  const payload: SessionUser = {
    userId: user.userId,
    email: user.email,
    name: user.name,
    exp: nowMs + ttlMs,
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signatureB64 = crypto
    .createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");

  return `${payloadB64}.${signatureB64}`;
}

export function verifySessionToken(
  token: string,
  options?: VerifySessionOptions,
): SessionUser | null {
  if (typeof token !== "string" || token.length === 0) {
    return null;
  }

  const secret = getAuthSecret(options?.secret);
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [payloadB64, signatureB64] = parts;
  if (!payloadB64 || !signatureB64) {
    return null;
  }

  try {
    const expectedSig = crypto
      .createHmac("sha256", secret)
      .update(payloadB64)
      .digest();
    const providedSig = Buffer.from(signatureB64, "base64url");

    if (providedSig.length !== expectedSig.length) {
      return null;
    }

    if (!crypto.timingSafeEqual(providedSig, expectedSig)) {
      return null;
    }

    const decoded = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8"),
    ) as unknown;

    if (
      typeof decoded !== "object" ||
      decoded === null ||
      Array.isArray(decoded)
    ) {
      return null;
    }

    const candidate = decoded as Record<string, unknown>;
    if (
      typeof candidate.userId !== "number" ||
      !Number.isInteger(candidate.userId) ||
      candidate.userId <= 0 ||
      typeof candidate.email !== "string" ||
      candidate.email.length === 0 ||
      typeof candidate.name !== "string" ||
      candidate.name.length === 0 ||
      typeof candidate.exp !== "number" ||
      !Number.isFinite(candidate.exp)
    ) {
      return null;
    }

    const nowMs = options?.nowMs ?? Date.now();
    if (nowMs >= candidate.exp) {
      return null;
    }

    return {
      userId: candidate.userId,
      email: candidate.email,
      name: candidate.name,
      exp: candidate.exp,
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }
  return verifySessionToken(token);
}

export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}

export async function setSessionCookie(
  user: Omit<SessionUser, "exp">,
): Promise<string> {
  const token = signSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
  return token;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}
