"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { startTransition, useActionState } from "react";
import { loginAction, type AuthActionState } from "@/actions/auth";

const INITIAL_STATE: AuthActionState = {};
const DEMO_PASSWORD = "Password123!";

export function LoginForm() {
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "";
  const [state, formAction, isPending] = useActionState(
    loginAction,
    INITIAL_STATE,
  );

  function handleDemoLogin(email: string) {
    const formData = new FormData();
    formData.set("email", email);
    formData.set("password", DEMO_PASSWORD);
    if (nextPath) {
      formData.set("next", nextPath);
    }

    startTransition(() => {
      formAction(formData);
    });
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Sign in
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Access seat reservations and organizer tools.
        </p>
      </div>

      {state.error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {state.error}
        </div>
      )}

      <form action={formAction} className="space-y-4" noValidate>
        {nextPath && <input type="hidden" name="next" value={nextPath} />}

        <div>
          <label
            htmlFor="login-email"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Email
          </label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            disabled={isPending}
            placeholder="you@example.com"
            className="mt-1.5 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-100"
          />
          {state.fieldErrors?.email?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.email[0]}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Password
          </label>
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            disabled={isPending}
            placeholder="••••••••"
            className="mt-1.5 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-100"
          />
          {state.fieldErrors?.password?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.password[0]}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {isPending ? "Signing in..." : "Sign in"}
        </button>
      </form>

      <div className="mt-6 border-t border-zinc-200 pt-5 dark:border-zinc-800">
        <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
          1-Click Demo Login (Recruiters / Evaluators)
        </p>
        <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
          Signs in with seeded accounts using real database verification and
          HTTP-only JWT sessions.
        </p>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleDemoLogin("organizer@demo.com")}
            className="rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            Demo Organizer
            <span className="block font-normal text-zinc-500 dark:text-zinc-400">
              organizer@demo.com
            </span>
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => handleDemoLogin("user1@demo.com")}
            className="rounded-lg border border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-900 transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            Demo User
            <span className="block font-normal text-zinc-500 dark:text-zinc-400">
              user1@demo.com
            </span>
          </button>
        </div>
      </div>

      <p className="mt-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
        Don&apos;t have an account?{" "}
        <Link
          href="/signup"
          className="font-medium text-zinc-900 underline underline-offset-4 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-zinc-300"
        >
          Sign up
        </Link>
      </p>
    </div>
  );
}
