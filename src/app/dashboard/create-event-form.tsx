"use client";

import { useActionState, useEffect, useRef } from "react";
import {
  createEventAction,
  type OrganizerFormState,
} from "@/actions/organizer";

const INITIAL_STATE: OrganizerFormState = {};

export function CreateEventForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, isPending] = useActionState(
    createEventAction,
    INITIAL_STATE,
  );

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
    }
  }, [state]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-xs dark:border-zinc-800 dark:bg-zinc-950"
      noValidate
    >
      <h2 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
        Create New Event
      </h2>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        Publishes immediately and invalidates the cached event catalog.
      </p>

      {state.error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {state.error}
        </div>
      )}
      {state.ok && state.message && (
        <div
          role="status"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {state.message}
        </div>
      )}

      <div className="mt-4 space-y-3">
        <div>
          <label
            htmlFor="event-title"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Event Title
          </label>
          <input
            id="event-title"
            name="title"
            type="text"
            required
            disabled={isPending}
            placeholder="Postgres Internals Live"
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {state.fieldErrors?.title?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.title[0]}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="event-slug"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            URL Slug
          </label>
          <input
            id="event-slug"
            name="slug"
            type="text"
            required
            disabled={isPending}
            placeholder="postgres-internals-live"
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-mono text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {state.fieldErrors?.slug?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.slug[0]}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="event-description"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Description
          </label>
          <textarea
            id="event-description"
            name="description"
            rows={3}
            required
            disabled={isPending}
            placeholder="Describe the session, venue, or concurrency lab..."
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {state.fieldErrors?.description?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.description[0]}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {isPending ? "Creating Event..." : "Create Event"}
        </button>
      </div>
    </form>
  );
}
