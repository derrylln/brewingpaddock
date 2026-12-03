import { currentUser } from "@clerk/nextjs/server";

import { checkoutOpen, createCheckout } from "@/lib/payments";

export const dynamic = "force-dynamic";

/**
 * Open a hosted checkout for the signed-in visitor.
 *
 * The pass is tied to a Clerk account, so there has to be one before Stripe is
 * asked for money: a session created for a signed-out browser could not be
 * granted to anyone afterwards. `appUrl` is built from the request's own origin
 * rather than an env var, so a preview deployment returns to itself.
 */
export async function POST(request: Request) {
  if (!checkoutOpen()) {
    return Response.json(
      { error: "Checkout is not open yet." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  let user;
  try {
    user = await currentUser();
  } catch {
    user = null;
  }
  if (!user) {
    return Response.json(
      { error: "Sign in first — the pass is tied to your account." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const email = user.emailAddresses[0]?.emailAddress ?? null;
  const origin = new URL(request.url).origin;
  const result = await createCheckout({ userId: user.id, email, origin });
  if ("error" in result) {
    return Response.json(
      { error: result.error },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    { url: result.url },
    { headers: { "Cache-Control": "no-store" } },
  );
}
