"use client";

import { useState } from "react";

/**
 * The buy button.
 *
 * It only asks the server for a Stripe session URL and then leaves the site: the
 * card form and the receipt live on Stripe's hosted page, and access is granted
 * by the webhook, never by this component. A signed-out visitor is sent to
 * `/unlock` first, because the pass has to belong to an account.
 */
export default function PassCheckout({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/checkout", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (res.status === 401) {
        window.location.assign("/unlock");
        return;
      }
      if (!res.ok || !data.url) {
        setError(data.error ?? "Checkout is not available right now.");
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Checkout is not available right now.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="pass-checkout">
      <button className="btn btn-primary" type="button" onClick={start} disabled={busy}>
        {busy ? "Opening checkout…" : label}
      </button>
      {error ? (
        <span className="mono data-note" role="status">
          {error}
        </span>
      ) : null}
    </span>
  );
}
