"use client";

import { useEffect } from "react";
import { ErrorPanel } from "../components/ErrorBoundary";
import { ui } from "../components/ui-classes";

/** Shown when any page below the root layout fails while rendering. */
export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[route error]", error);
  }, [error]);

  return (
    <div className={ui.page}>
      <main className="mx-auto max-w-xl px-4 py-16">
        <ErrorPanel reference={error.digest} onRetry={reset} />
      </main>
    </div>
  );
}
