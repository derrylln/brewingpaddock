import type { Metadata } from "next";
import Link from "next/link";
import OwnerSignIn from "@/components/OwnerSignIn";
import { clerkConfigured } from "@/lib/clerk";
import { isOwner } from "@/lib/owner";
import { passPrice } from "@/lib/pricing";

export const metadata: Metadata = {
  title: "Owner access",
  robots: { index: false, follow: false },
};

/** The page reads the session, so it renders per request. */
export const dynamic = "force-dynamic";

export default async function UnlockPage() {
  const clerk = clerkConfigured();
  const owner = await isOwner();
  const price = passPrice();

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

        <div className="panel unlock-price">
          <p className="mono field-label">Paddock pass</p>
          <p className="pass-price">
            <span>{price.usd}</span>
            <span className="mono pass-price-currency">USD</span>
            <span className="pass-price-or">or</span>
            <span>{price.idr}</span>
            <span className="mono pass-price-currency">IDR</span>
          </p>
          <p className="data-note mono">
            One pass, two currencies. Passes are not on sale yet — this page signs the owner in.{" "}
            <Link className="text-link" href="/pricing">
              What the pass includes ↗
            </Link>
          </p>
        </div>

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
