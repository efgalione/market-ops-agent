import { ApiClientError } from "../api/types.ts";

interface ErrorBannerProps {
  error: unknown;
  onDismiss?: () => void;
}

export function ErrorBanner({ error, onDismiss }: ErrorBannerProps) {
  if (!error) {
    return null;
  }

  const message =
    error instanceof Error ? error.message : "An unexpected error occurred.";
  const status = error instanceof ApiClientError ? error.status : null;
  const traceId = error instanceof ApiClientError ? error.traceId : null;

  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/60 dark:text-rose-100"
    >
      <div className="space-y-1">
        <p className="font-semibold">
          {status ? `Request failed (HTTP ${status})` : "Request failed"}
        </p>
        <p>{message}</p>
        {traceId ? (
          <p className="font-mono text-xs text-rose-700 dark:text-rose-300">
            Trace ID: {traceId}
          </p>
        ) : null}
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md px-2 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 dark:text-rose-200 dark:hover:bg-rose-900/60"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}
