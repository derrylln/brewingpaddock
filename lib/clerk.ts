/**
 * Clerk is the second door to the owner pages: sign in with the owner account
 * and the pass is issued for you. It is optional on purpose — with no keys the
 * deployment keeps only the owner key, so the site never depends on a vendor
 * being configured, and a broken Clerk install cannot lock the owner out.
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
