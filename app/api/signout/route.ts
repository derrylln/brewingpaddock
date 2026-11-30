import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * The owner-key door is gone, so a `bp_owner` cookie left in an old browser is
 * worthless — this drops it. Clerk's own session is ended in the browser by
 * `signOut()` in `components/OwnerSignIn.tsx`; this route only clears up after
 * the retired key pass so signing out really leaves nothing behind.
 */
export function POST() {
  const response = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } },
  );
  response.cookies.set("bp_owner", "", { path: "/", maxAge: 0 });
  return response;
}
