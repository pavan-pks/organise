"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth-session";
import { ensureDemoOrganizerSeeded } from "@/lib/demo-seed";

export type AuthActionResult =
  | { ok: true; redirectTo: string }
  | { ok: false; error: string };

export interface SignupInput {
  name: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

const SignupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(80, "Name must be at most 80 characters."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters."),
});

const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
});

function extractSignupRaw(input: SignupInput | FormData): unknown {
  if (typeof FormData !== "undefined" && input instanceof FormData) {
    return {
      name: String(input.get("name") ?? ""),
      email: String(input.get("email") ?? ""),
      password: String(input.get("password") ?? ""),
    };
  }
  return input;
}

function extractLoginRaw(input: LoginInput | FormData): unknown {
  if (typeof FormData !== "undefined" && input instanceof FormData) {
    return {
      email: String(input.get("email") ?? ""),
      password: String(input.get("password") ?? ""),
    };
  }
  return input;
}

function getPgErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  if (typeof err.code === "string") {
    return err.code;
  }
  if (err.cause && typeof err.cause.code === "string") {
    return err.cause.code;
  }
  return undefined;
}

function safeRevalidateLayout(): void {
  try {
    revalidatePath("/", "layout");
  } catch {
    // No-op when executed outside a Next.js request context (e.g., unit tests).
  }
}

export async function signupAction(
  input: SignupInput | FormData,
): Promise<AuthActionResult> {
  const parsed = SignupSchema.safeParse(extractSignupRaw(input));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid signup input.",
    };
  }

  const db = getDb();
  const normalizedEmail = parsed.data.email;
  const passwordHash = hashPassword(parsed.data.password);

  try {
    const [created] = await db
      .insert(users)
      .values({
        name: parsed.data.name,
        email: normalizedEmail,
        passwordHash,
      })
      .returning();

    if (!created) {
      return { ok: false, error: "Could not create account." };
    }

    await setSessionCookie({
      userId: created.id,
      email: created.email,
      name: created.name,
    });
    safeRevalidateLayout();

    return { ok: true, redirectTo: "/dashboard" };
  } catch (error) {
    if (getPgErrorCode(error) === "23505") {
      return {
        ok: false,
        error: "An account with this email already exists.",
      };
    }
    throw error;
  }
}

export async function loginAction(
  input: LoginInput | FormData,
): Promise<AuthActionResult> {
  const parsed = LoginSchema.safeParse(extractLoginRaw(input));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid login credentials.",
    };
  }

  const db = getDb();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, parsed.data.email))
    .limit(1);

  if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
    return {
      ok: false,
      error: "Invalid email or password.",
    };
  }

  await setSessionCookie({
    userId: user.id,
    email: user.email,
    name: user.name,
  });
  safeRevalidateLayout();

  return { ok: true, redirectTo: "/dashboard" };
}

export async function demoLoginAction(): Promise<AuthActionResult> {
  const { user } = await ensureDemoOrganizerSeeded();

  await setSessionCookie({
    userId: user.id,
    email: user.email,
    name: user.name,
  });
  safeRevalidateLayout();

  return { ok: true, redirectTo: "/dashboard" };
}

export async function logoutAction(): Promise<AuthActionResult> {
  await clearSessionCookie();
  safeRevalidateLayout();
  return { ok: true, redirectTo: "/" };
}
