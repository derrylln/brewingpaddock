"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Clerk only exists in the browser here: the modal signs in on the client, so
 * the server-rendered page behind it has to be asked for again afterwards.
 */
export default function OwnerSignIn({ owner }: { owner: boolean }) {
  const { isLoaded, userId } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoaded && userId && !owner) router.refresh();
  }, [isLoaded, userId, owner, router]);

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
          <UserButton />
        </div>
        <p className="data-note mono">
          The full plan sheet and the race forecast are open on this account.
        </p>
      </div>
    );
  }

  if (isLoaded && userId) {
    return (
      <div className="panel unlock-form">
        <p className="mono field-label">Not the owner account</p>
        <p className="data-note mono">
          You are signed in, but this account is not the one the sheets are open to. Switch to the
          owner account, or unlock with the owner key below.
        </p>
        <div className="unlock-row">
          <UserButton />
        </div>
      </div>
    );
  }

  return (
    <div className="panel unlock-form">
      <p className="mono field-label">Owner account</p>
      <p className="data-note mono">
        Sign in with the owner account and the sheets open for this session. No key to type.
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
