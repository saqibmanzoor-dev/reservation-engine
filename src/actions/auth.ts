"use server";

import { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  clearSessionCookie,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isOrganizerSignupEnabled } from "@/lib/request-auth";

export interface AuthActionState {
  error?: string;
  fieldErrors?: {
    email?: string[];
    password?: string[];
    role?: string[];
  };
}

const signupSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Please enter a valid email address.")),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters long.")
    .max(128, "Password must be at most 128 characters."),
  role: z
    .preprocess(
      (val) => (val === "" || val === null || val === undefined ? undefined : val),
      z.enum(["USER", "ORGANIZER"]).optional().default("USER"),
    ),
});

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Please enter a valid email address.")),
  password: z.string().min(1, "Password is required."),
});

function getSafeRedirectPath(
  rawNext: FormDataEntryValue | null,
  fallback = "/",
): string {
  if (typeof rawNext !== "string") {
    return fallback;
  }
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}

export async function signupAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = signupSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
    role: formData.get("role"),
  });

  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return {
      error: "Please fix the highlighted fields.",
      fieldErrors: {
        email: fieldErrors.email,
        password: fieldErrors.password,
        role: fieldErrors.role,
      },
    };
  }

  const { email, password } = parsed.data;
  const role =
    parsed.data.role === "ORGANIZER" && isOrganizerSignupEnabled()
      ? "ORGANIZER"
      : "USER";

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existingUser) {
      return {
        error: "An account with this email already exists.",
        fieldErrors: {
          email: ["This email is already registered."],
        },
      };
    }

    const passwordHash = await hashPassword(password);

    const user = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role,
      },
      select: {
        id: true,
        email: true,
        role: true,
      },
    });

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
  } catch (err: unknown) {
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      return {
        error: "An account with this email already exists.",
        fieldErrors: {
          email: ["This email is already registered."],
        },
      };
    }

    console.error("[signupAction] Unexpected error:", err);
    return {
      error: "Unable to create account right now. Please try again.",
    };
  }

  redirect("/");
}

export async function loginAction(
  _prevState: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    const { fieldErrors } = z.flattenError(parsed.error);
    return {
      error: "Please enter a valid email and password.",
      fieldErrors: {
        email: fieldErrors.email,
        password: fieldErrors.password,
      },
    };
  }

  const { email, password } = parsed.data;

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        passwordHash: true,
        role: true,
      },
    });

    if (!user) {
      return { error: "Invalid email or password." };
    }

    const isValid = await verifyPassword(password, user.passwordHash);
    if (!isValid) {
      return { error: "Invalid email or password." };
    }

    await setSessionCookie({
      userId: user.id,
      email: user.email,
      role: user.role,
    });
  } catch (err: unknown) {
    console.error("[loginAction] Unexpected error:", err);
    return {
      error: "Unable to sign in right now. Please try again.",
    };
  }

  const nextPath = getSafeRedirectPath(formData.get("next"), "/");
  redirect(nextPath);
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/login");
}
