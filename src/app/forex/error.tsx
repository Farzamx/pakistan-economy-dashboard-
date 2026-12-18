"use client";

// Error state for /forex (G45). Shown only if rendering the page throws; the data loader itself never throws (an unavailable pair is shown as such).
export default function ForexError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="min-h-[60vh] w-full bg-pe-bg">
      <div className="mx-auto flex max-w-[720px] flex-col gap-3 px-4 py-10">
        <h1 className="text-[22px] font-semibold text-pe-text">Exchange rates could not be shown</h1>
        <p className="text-[15px] leading-relaxed text-pe-text-2">
          Something went wrong while preparing this page. No figures are shown rather than possibly wrong ones. Try again, or come back in a few minutes.
        </p>
        <div>
          <button
            type="button"
            onClick={reset}
            className="rounded-[var(--pe-radius)] border border-pe-border-strong bg-pe-surface px-3 py-1.5 text-[14px] font-medium text-pe-text hover:bg-pe-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pe-focus)]"
          >
            Try again
          </button>
        </div>
      </div>
    </div>
  );
}
