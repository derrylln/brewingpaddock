import Link from "next/link";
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
  compact = false,
  title,
  copy,
  price,
  children,
  height,
}: {
  /** A smaller card, for a lock that sits inside a panel rather than a page. */
  compact?: boolean;
  title: string;
  copy: string;
  /** The pass price, supplied by a server page so no env lands in a client bundle. */
  price?: { usd: string; idr: string };
  children: ReactNode;
  /** How much of the blurred content to show before the fade. */
  height?: number;
}) {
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
          {price ? (
            <span className="paywall-price">
              <span>{price.usd} USD</span>
              <span className="mono paywall-price-alt">or {price.idr} IDR</span>
            </span>
          ) : null}
          {compact ? null : (
            <Link className="btn btn-primary" href="/pricing">
              See the pass
            </Link>
          )}
          <a className="mono text-link" href="/unlock">
            Owner? Sign in ↗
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
