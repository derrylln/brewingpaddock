import { auth, currentUser } from "@clerk/nextjs/server";

import { clerkConfigured, ownerEmail } from "@/lib/clerk";
import { hasPass } from "@/lib/payments";

/**
 * The owner is the one Clerk account whose email matches `OWNER_EMAIL`. The
 * check runs on the server, so the full sheets are never sent to a browser that
 * is not signed in as that account.
 */
async function clerkOwner(): Promise<boolean> {
  const wanted = ownerEmail();
  if (!wanted || !clerkConfigured()) return false;
  try {
    const { userId } = await auth();
    if (!userId) return false;
    const user = await currentUser();
    return (user?.emailAddresses ?? []).some(
      (address) => address.emailAddress.toLowerCase() === wanted,
    );
  } catch (error) {
    // A Clerk outage should close the sheets, not break the page.
    console.error("[owner] clerk lookup failed", error);
    return false;
  }
}

/**
 * Whether this request may read the paid sheets.
 *
 * Two ways in: the owner account, and a paid pass held by whichever Clerk account
 * is signed in. The name is kept because every gate already reads it, but it is
 * an entitlement check rather than an identity check — `clerkOwner` is the part
 * that is about who.
 */
export async function isOwner(): Promise<boolean> {
  if (await clerkOwner()) return true;
  return hasPass();
}
