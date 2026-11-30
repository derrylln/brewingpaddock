import { cookies } from "next/headers";

/**
 * The owner pass is a signed-off cookie, not a login: there is one key, it lives
 * in the deployment's environment, and the cookie holds a digest of it so the
 * key itself never travels back to a browser.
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

/** Whether this request carries the owner pass. Reads cookies, so callers render dynamically. */
export async function isOwner(): Promise<boolean> {
  const key = ownerKey();
  if (!key) return false;
  const token = (await cookies()).get(OWNER_COOKIE)?.value;
  if (!token) return false;
  return token === (await ownerToken(key));
}
