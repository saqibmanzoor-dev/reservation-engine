export default function Loading() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="animate-pulse space-y-6">
        <div className="space-y-2">
          <div className="h-3 w-40 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-8 w-72 rounded bg-zinc-200 dark:bg-zinc-800" />
          <div className="h-4 w-96 max-w-full rounded bg-zinc-200 dark:bg-zinc-800" />
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="h-60 rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
          <div className="h-60 rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950" />
        </div>
      </div>
    </main>
  );
}
