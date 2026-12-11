"use client";

import { useEffect } from "react";

/**
 * Last resort: shown when the root layout itself fails.
 * It must bring its own <html> and <body>, and uses plain inline styles because the
 * stylesheet may be the thing that failed.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global error]", error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#fafafa", color: "#171717", margin: 0 }}>
        <main role="alert" style={{ maxWidth: 520, margin: "0 auto", padding: "80px 16px", textAlign: "center" }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something went wrong</h1>
          <p style={{ color: "#525252", marginBottom: 20 }}>
            The app could not load. Your work is saved. Please try again.
          </p>
          {error.digest ? <p style={{ fontSize: 12, color: "#737373" }}>Reference: {error.digest}</p> : null}
          <button
            type="button"
            onClick={reset}
            style={{ background: "#4f46e5", color: "#fff", border: 0, borderRadius: 8, padding: "10px 18px", fontSize: 14, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
