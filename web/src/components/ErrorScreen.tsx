import { Component, useEffect, type ReactNode } from 'react';
import { useRouteError } from 'react-router';

/**
 * Shown instead of a blank page when a page fails while drawing. The links
 * load the app afresh, so whatever broke does not carry over.
 */
export function ErrorScreen() {
  return (
    <main className="flex min-h-screen items-start justify-center bg-page p-8 text-ink">
      <div className="flex max-w-lg flex-col gap-3 rounded-2xl border border-line bg-surface p-6">
        <h1 className="text-[28px] leading-9 font-bold tracking-tight">Something went wrong</h1>
        <p className="text-muted">This page ran into a problem. Your recipes and plans are safe on the server.</p>
        <div className="flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => window.location.reload()} className="h-11 cursor-pointer rounded-xl bg-accent px-[18px] font-semibold text-on-accent hover:brightness-110">
            Try again
          </button>
          <a href="/" className="font-semibold">
            Back to all recipes
          </a>
        </div>
      </div>
    </main>
  );
}

/** The router's error page: logs the error for whoever opens the console. */
export function RouteError() {
  const error = useRouteError();
  useEffect(() => console.error(error), [error]);
  return <ErrorScreen />;
}

/** Last resort for failures outside the pages (the notices, the router itself). */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error(error);
  }

  override render() {
    return this.state.failed ? <ErrorScreen /> : this.props.children;
  }
}
