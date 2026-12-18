"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signupAction, type AuthActionState } from "@/actions/auth";

const INITIAL_STATE: AuthActionState = {};

interface SignupFormProps {
  allowOrganizerSignup: boolean;
}

export function SignupForm({ allowOrganizerSignup }: SignupFormProps) {
  const [state, formAction, isPending] = useActionState(
    signupAction,
    INITIAL_STATE,
  );

  return (
    <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          Create an account
        </h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Reserve seats or manage high-concurrency event slots.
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
        <div>
          <label
            htmlFor="signup-email"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Email
          </label>
          <input
            id="signup-email"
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
            htmlFor="signup-password"
            className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
          >
            Password
          </label>
          <input
            id="signup-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
            disabled={isPending}
            placeholder="Minimum 8 characters"
            className="mt-1.5 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-100"
          />
          {state.fieldErrors?.password?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.password[0]}
            </p>
          )}
        </div>

        {allowOrganizerSignup && (
          <div>
            <label
              htmlFor="signup-role"
              className="block text-sm font-medium text-zinc-800 dark:text-zinc-200"
            >
              Role{" "}
              <span className="font-normal text-zinc-500 dark:text-zinc-400">
                (optional — demo selector)
              </span>
            </label>
            <select
              id="signup-role"
              name="role"
              defaultValue="USER"
              disabled={isPending}
              className="mt-1.5 block w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-100"
            >
              <option value="USER">User (default — reserve seats)</option>
              <option value="ORGANIZER">
                Organizer (manage events &amp; dashboard)
              </option>
            </select>
            {state.fieldErrors?.role?.[0] && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {state.fieldErrors.role[0]}
              </p>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {isPending ? "Creating account..." : "Create account"}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-zinc-600 dark:text-zinc-400">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-zinc-900 underline underline-offset-4 hover:text-zinc-700 dark:text-zinc-100 dark:hover:text-zinc-300"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
