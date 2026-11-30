import type { Metadata } from "next";
import OwnerSignIn from "@/components/OwnerSignIn";
import { clerkConfigured } from "@/lib/clerk";
import { isOwner } from "@/lib/owner";

export const metadata: Metadata = {
  title: "Owner access",
  robots: { index: false, follow: false },
};

/** The page reads the session, so it renders per request. */
export const dynamic = "force-dynamic";

export default async function UnlockPage() {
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
            with the owner account and they open for this session; nothing else on the site changes,
            and signing out closes them again.
          </p>
        </header>

        {clerk ? (
          <OwnerSignIn owner={owner} />
        ) : (
          <p className="data-note mono">
            Sign-in is not configured on this deployment. Set{" "}
            <span className="mono">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</span>,{" "}
            <span className="mono">CLERK_SECRET_KEY</span> and{" "}
            <span className="mono">OWNER_EMAIL</span>, then redeploy.
          </p>
        )}
      </div>
    </div>
  );
}
