import { cookies } from "next/headers";
import { auth, currentUser } from "@clerk/nextjs/server";

import { clerkConfigured, ownerEmail } from "@/lib/clerk";

/**
 * The owner pass is one of two things: a cookie holding a digest of the owner
 * key, or a Clerk session signed in as the owner account. Both are checked on
 * the server, so the full sheets are never sent to a browser that has neither.
 */
export const OWNER_COOKIE = "bp_owner";

const encoder = new TextEncoder();

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** The value the unlock route writes into the cookie. */
export async function ownerToken(key: string): Promise<string> {
  return digest(`brewing-paddock-owner:${key}`);
}

export function ownerKey(): string {
  return (process.env.OWNER_KEY ?? "").trim();
}

/** Whether this request carries the cookie the unlock route issues. */
async function keyOwner(): Promise<boolean> {
  const key = ownerKey();
  if (!key) return false;
  const token = (await cookies()).get(OWNER_COOKIE)?.value;
  if (!token) return false;
  return token === (await ownerToken(key));
}

/** Whether a signed-in Clerk account belongs to the owner. */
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

/** Whether this request is the owner. Reads cookies and the session, so callers render dynamically. */
export async function isOwner(): Promise<boolean> {
  if (await keyOwner()) return true;
  return clerkOwner();
}
