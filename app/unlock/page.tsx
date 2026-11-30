import type { Metadata } from "next";
import OwnerSignIn from "@/components/OwnerSignIn";
import { clerkConfigured } from "@/lib/clerk";
import { isOwner, ownerKey } from "@/lib/owner";

export const metadata: Metadata = {
  title: "Owner access",
  robots: { index: false, follow: false },
};

/** The page reads the session and the pass, so it renders per request. */
export const dynamic = "force-dynamic";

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
  const keyConfigured = ownerKey().length > 0;
  const clerk = clerkConfigured();
  const owner = await isOwner();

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
            The strategist&apos;s full plan sheet and the race forecast sit behind the pass. Sign in
            with the owner account, or type the owner key; either opens the sheets in this browser
            and nothing else on the site changes.
          </p>
        </header>

        {clerk ? <OwnerSignIn owner={owner} /> : null}

        <form className="panel unlock-form" action="/api/unlock" method="post">
          <input type="hidden" name="next" value={target} />
          <label className="mono field-label" htmlFor="owner-key">
            {clerk ? "Or the owner key" : "Owner key"}
          </label>
          <div className="unlock-row">
            <input
              className="input"
              id="owner-key"
              name="key"
              type="password"
              autoComplete="current-password"
              required
              autoFocus={!clerk}
            />
            <button className="btn btn-primary" type="submit">
              Unlock
            </button>
          </div>
          {error ? (
            <p className="mono ai-error">{ERRORS[error] ?? "The unlock link is not valid."}</p>
          ) : null}
          {keyConfigured ? null : (
            <p className="data-note mono">
              No owner key is configured on this deployment, so the key form cannot issue a pass.
            </p>
          )}
        </form>

        {clerk || keyConfigured ? null : (
          <p className="data-note mono">
            This deployment has no pass configured at all: set the Clerk keys and{" "}
            <span className="mono">OWNER_EMAIL</span>, or an <span className="mono">OWNER_KEY</span>.
          </p>
        )}

        <p className="data-note mono">
          Unlocked already and want to check the public view?{" "}
          <a className="text-link" href="/api/unlock">
            Clear the key pass ↗
          </a>
        </p>
      </div>
    </div>
  );
}
