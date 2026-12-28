import { useState, type FormEvent } from "react";
import { Button } from "./ui/button.tsx";

export const LINKEDIN_URL = "https://www.linkedin.com/in/efgalione/";
export const GATE_STORAGE_KEYS = {
  asks: "market-ops-chat-asks",
  verified: "market-ops-linkedin-verified",
  admin: "market-ops-admin-unlocked",
} as const;

const AUTHOR_RE =
  /^(?:https?:\/\/(?:www\.)?linkedin\.com\/in\/)?efgalione\/?$/i;

export function isValidAuthorLinkedIn(value: string): boolean {
  return AUTHOR_RE.test(value.trim());
}

export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / blocked storage: keep in-memory state only.
  }
}

interface LinkedInGateModalProps {
  open: boolean;
  onClose: () => void;
  onVerified: () => void;
}

export function LinkedInGateModal({
  open,
  onClose,
  onVerified,
}: LinkedInGateModalProps) {
  const [input, setInput] = useState("");
  const [hasError, setHasError] = useState(false);

  if (!open) {
    return null;
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!isValidAuthorLinkedIn(input)) {
      setHasError(true);
      return;
    }
    setHasError(false);
    setInput("");
    onVerified();
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="linkedin-gate-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <h3 id="linkedin-gate-title" className="text-lg font-semibold">
            Continue chatting
          </h3>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Enter the author&apos;s LinkedIn URL or handle to unlock unlimited chat
          and admin mode.
        </p>
        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-3">
          <label
            htmlFor="linkedin-author-input"
            className="text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Author LinkedIn
          </label>
          <input
            id="linkedin-author-input"
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {hasError ? (
            <p
              role="alert"
              className="text-xs text-rose-600 dark:text-rose-400"
            >
              Please enter <code>efgalione</code> or{" "}
              <a
                href={LINKEDIN_URL}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                {LINKEDIN_URL}
              </a>
              .
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Dismiss
            </Button>
            <Button type="submit" size="sm">
              Unlock
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
