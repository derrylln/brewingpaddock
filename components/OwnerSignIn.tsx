"use client";

import { SignInButton, useAuth, useClerk } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Clerk only exists in the browser here: the modal signs in on the client, so
 * the server-rendered page behind it has to be asked for again afterwards.
 */
export default function OwnerSignIn({ owner }: { owner: boolean }) {
  const { isLoaded, userId } = useAuth();
  const { signOut } = useClerk();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isLoaded && userId && !owner) router.refresh();
  }, [isLoaded, userId, owner, router]);

  /**
   * Clerk ends its own session in the browser; the POST drops any retired
   * owner-key cookie still sitting in this browser, so signing out leaves
   * nothing that could reopen the sheets.
   */
  const leave = async () => {
    setBusy(true);
    try {
      await fetch("/api/signout", { method: "POST" });
    } catch {
      // The Clerk sign-out below is the one that matters; a stale key cookie is inert.
    }
    await signOut({ redirectUrl: "/unlock" });
    router.refresh();
  };

  if (owner) {
    return (
      <div className="panel unlock-form">
        <p className="mono field-label">Signed in as the owner</p>
        <div className="unlock-row">
          <a className="btn btn-primary" href="/strategy">
            The strategist
          </a>
          <a className="btn btn-primary" href="/predict">
            The predictor
          </a>
          <button className="btn" type="button" onClick={leave} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
        <p className="data-note mono">
          The full plan sheet and the race forecast are open on this account. Signing out closes
          them again.
        </p>
      </div>
    );
  }

  if (isLoaded && userId) {
    return (
      <div className="panel unlock-form">
        <p className="mono field-label">Not the owner account</p>
        <p className="data-note mono">
          You are signed in, but this account is not the one the sheets are open to. Sign out and use
          the owner account.
        </p>
        <div className="unlock-row">
          <button className="btn btn-primary" type="button" onClick={leave} disabled={busy}>
            {busy ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="panel unlock-form">
      <p className="mono field-label">Owner account</p>
      <p className="data-note mono">
        Sign in with the owner account and the sheets open for this session.
      </p>
      <div className="unlock-row">
        <SignInButton mode="modal">
          <button className="btn btn-primary" type="button">
            Sign in
          </button>
        </SignInButton>
      </div>
    </div>
  );
}
