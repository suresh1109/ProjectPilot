"use client";

import Link from "next/link";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { ui } from "./ui-classes";

/** Friendly "something went wrong" panel, shared by the boundary and by app/error.tsx. */
export function ErrorPanel({
  title = "Something went wrong",
  message = "This part of the page could not be shown. Your work is saved. Try again, or go back to your home page.",
  reference,
  onRetry,
  showHome = true,
}: {
  title?: string;
  message?: string;
  /** an error reference (digest) that helps when reporting the problem */
  reference?: string;
  onRetry?: () => void;
  showHome?: boolean;
}) {
  return (
    <div role="alert" className={`${ui.card} text-center`}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className={`${ui.muted} mt-2`}>{message}</p>
      {reference ? <p className="mt-2 text-xs text-neutral-500">Reference: {reference}</p> : null}
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {onRetry ? (
          <button type="button" onClick={onRetry} className={ui.primary}>
            Try again
          </button>
        ) : null}
        {showHome ? (
          <Link href="/" className={ui.secondary}>
            Go to my home page
          </Link>
        ) : null}
      </div>
    </div>
  );
}

type Props = {
  children: ReactNode;
  title?: string;
  message?: string;
  /** called after the student presses "Try again" */
  onReset?: () => void;
  /** replace the default panel completely */
  fallback?: ReactNode;
};

/**
 * Catches errors while rendering its children (for example a chart that receives odd data)
 * so one broken widget does not blank the whole page.
 *
 *   <ErrorBoundary title="The chart could not be shown">
 *     <ProgressChart ... />
 *   </ErrorBoundary>
 */
export default class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.error) {
      return (
        this.props.fallback ?? (
          <ErrorPanel title={this.props.title} message={this.props.message} onRetry={this.reset} showHome={false} />
        )
      );
    }
    return this.props.children;
  }
}
