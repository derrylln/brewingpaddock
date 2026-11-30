import { NextResponse, type NextRequest } from "next/server";
import { OWNER_COOKIE, ownerKey, ownerToken } from "@/lib/owner";
import { LIMITS, guard, withGuardHeaders } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Redirects are relative on purpose: behind Cloudflare and the dev proxy the
 * request URL carries the internal origin, so an absolute Location would send
 * the browser to an address it cannot reach.
 */
function redirect(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

/** Only same-site paths are allowed as a destination, never a scheme or a host. */
function destination(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return "/";
  return value;
}

/** Dropping the pass, so the owner can see the site the way a visitor does. */
export function GET() {
  const response = redirect("/unlock");
  response.cookies.set(OWNER_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}

async function grant(supplied: string, next: string) {
  const key = ownerKey();
  if (!key) return redirect("/unlock?error=setup");
  if (supplied.trim() !== key) {
    return redirect(`/unlock?error=key&next=${encodeURIComponent(next)}`);
  }
  const response = redirect(next);
  response.cookies.set(OWNER_COOKIE, await ownerToken(key), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
  return response;
}

export async function POST(request: NextRequest) {
  // The key is one secret: without a throttle it can be guessed at speed.
  const gate = await guard(request, "unlock", LIMITS.unlock.limit, LIMITS.unlock.windowMs);
  if (!gate.ok) return redirect("/unlock?error=throttle");

  const form = await request.formData().catch(() => null);
  const response = await grant(
    String(form?.get("key") ?? ""),
    destination(form ? String(form.get("next") ?? "") : ""),
  );
  return withGuardHeaders(response, gate);
}
