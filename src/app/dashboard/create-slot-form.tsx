"use client";

import { useActionState, useEffect, useRef } from "react";
import {
  createSlotAction,
  type OrganizerFormState,
} from "@/actions/organizer";

const INITIAL_STATE: OrganizerFormState = {};

interface EventOption {
  id: string;
  title: string;
}

export function CreateSlotForm({ events }: { events: EventOption[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, isPending] = useActionState(
    createSlotAction,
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
        Add Slot to Event
      </h2>
      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
        Sets both <code className="font-mono">totalCapacity</code> and{" "}
        <code className="font-mono">availableSeats</code> atomically.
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
            htmlFor="slot-event"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Event
          </label>
          <select
            id="slot-event"
            name="eventId"
            required
            disabled={isPending || events.length === 0}
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          >
            {events.length === 0 ? (
              <option value="">Create an event first</option>
            ) : (
              events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title}
                </option>
              ))
            )}
          </select>
          {state.fieldErrors?.eventId?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.eventId[0]}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="slot-start"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              Start Time
            </label>
            <input
              id="slot-start"
              name="startTime"
              type="datetime-local"
              required
              disabled={isPending || events.length === 0}
              className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {state.fieldErrors?.startTime?.[0] && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {state.fieldErrors.startTime[0]}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="slot-end"
              className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              End Time
            </label>
            <input
              id="slot-end"
              name="endTime"
              type="datetime-local"
              required
              disabled={isPending || events.length === 0}
              className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            />
            {state.fieldErrors?.endTime?.[0] && (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {state.fieldErrors.endTime[0]}
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="slot-capacity"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
          >
            Total Seat Capacity
          </label>
          <input
            id="slot-capacity"
            name="totalCapacity"
            type="number"
            min={1}
            max={10000}
            defaultValue={10}
            required
            disabled={isPending || events.length === 0}
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
          {state.fieldErrors?.totalCapacity?.[0] && (
            <p className="mt-1 text-xs text-red-600 dark:text-red-400">
              {state.fieldErrors.totalCapacity[0]}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isPending || events.length === 0}
          className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {isPending ? "Creating Slot..." : "Add Slot"}
        </button>
      </div>
    </form>
  );
}
