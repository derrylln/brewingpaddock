/**
 * Clerk is the only door to the owner pages: sign in with the account whose
 * email matches `OWNER_EMAIL` and the sheets open. It is optional on purpose —
 * with no keys the public site renders exactly as it always has, and a broken
 * Clerk install closes the sheets instead of breaking the pages.
 */
export function clerkConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() &&
      process.env.CLERK_SECRET_KEY?.trim(),
  );
}

/** The one signed-in account that sees the full sheets. */
export function ownerEmail(): string {
  return (process.env.OWNER_EMAIL ?? "").trim().toLowerCase();
}
