import type { ReactNode } from "react";

function LockGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4.5" y="10.4" width="15" height="10.1" rx="2.2" />
      <path d="M8.2 10.4V7.7a3.8 3.8 0 0 1 7.6 0v2.7" />
      <circle cx="12" cy="15.1" r="1.35" fill="currentColor" stroke="none" />
      <path d="M12 16.45v1.7" />
    </svg>
  );
}

/**
 * A locked feature. The card sits above the content it withholds, and the content
 * itself is blurred and clipped: enough shape to show what is inside, nothing
 * legible enough to use.
 *
 * The children are placeholders, never the live panels — a blurred copy of the
 * real thing would still pay for the fetch and the model call behind it.
 */
export default function PaywallGate({
  active = true,
  compact = false,
  title,
  copy,
  children,
  height,
}: {
  /** When false the children are rendered untouched, for pass holders. */
  active?: boolean;
  /** A smaller card, for a lock that sits inside a panel rather than a page. */
  compact?: boolean;
  title: string;
  copy: string;
  children: ReactNode;
  height?: number;
}) {
  if (!active) return <>{children}</>;

  return (
    <section className={compact ? "paywall is-compact" : "paywall"} aria-label="Pass holders only">
      <div className="paywall-card">
        <span className="paywall-lock" aria-hidden="true">
          <LockGlyph />
        </span>
        <div className="paywall-copy">
          <p className="mono kicker-red">Paddock pass</p>
          <h3>{title}</h3>
          <p>{copy}</p>
        </div>
        <div className="paywall-actions">
          {compact ? null : <span className="btn btn-primary paywall-soon">Passes open soon</span>}
          <a className="mono text-link" href="/unlock">
            Already have a key? Unlock ↗
          </a>
        </div>
      </div>
      <div
        className="paywall-body"
        style={height ? { maxHeight: `${height}px` } : undefined}
        aria-hidden="true"
      >
        {children}
      </div>
    </section>
  );
}
