import type { Metadata } from "next";
import { ownerKey } from "@/lib/owner";

export const metadata: Metadata = {
  title: "Owner access",
  robots: { index: false, follow: false },
};

const ERRORS: Record<string, string> = {
  key: "That key was not accepted.",
  setup: "This deployment has no owner key set, so nobody can unlock it yet.",
  throttle: "Too many attempts from this connection. Wait five minutes, then try again.",
};

export default async function UnlockPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const { error, next } = await searchParams;
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/predict";
  const configured = ownerKey().length > 0;

  return (
    <div className="page">
      <div className="shell">
        <header className="page-head">
          <p className="mono kicker-red">Paddock pass</p>
          <h1 className="page-title">
            Owner
            <br />
            <em>access.</em>
          </h1>
          <p className="page-deck">
            The strategist&apos;s full plan sheet and the race forecast sit behind the pass. An owner
            key unlocks this browser for a year; nothing else changes, and the key never leaves the
            server.
          </p>
        </header>

        <form className="panel unlock-form" action="/api/unlock" method="post">
          <input type="hidden" name="next" value={target} />
          <label className="mono field-label" htmlFor="owner-key">
            Owner key
          </label>
          <div className="unlock-row">
            <input
              className="input"
              id="owner-key"
              name="key"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
            />
            <button className="btn btn-primary" type="submit">
              Unlock
            </button>
          </div>
          {error ? (
            <p className="mono ai-error">{ERRORS[error] ?? "The unlock link is not valid."}</p>
          ) : null}
          {configured ? null : (
            <p className="data-note mono">
              No owner key is configured on this deployment, so the pass cannot be issued yet.
            </p>
          )}
        </form>

        <p className="data-note mono">
          Unlocked already and want to check the public view?{" "}
          <a className="text-link" href="/api/unlock">
            Sign this browser out ↗
          </a>
        </p>
      </div>
    </div>
  );
}
