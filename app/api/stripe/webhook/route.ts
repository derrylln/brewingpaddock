import { createHmac, timingSafeEqual } from "node:crypto";

import { grantPass, provisionalUntil, revokePass, stripeWebhookSecret } from "@/lib/payments";

export const dynamic = "force-dynamic";

/**
 * Stripe's only job here is to say who paid.
 *
 * The signature is verified against the raw body before anything is read: without
 * it, anyone who knows the URL could grant themselves the pass. Everything the
 * handler does is idempotent — Stripe retries events, and a retry must not take
 * access away from someone who is paid up.
 */

/** Stripe's own tolerance for a replayed signature, in seconds. */
const TOLERANCE = 300;

async function verified(body: string, header: string | null, secret: string): Promise<boolean> {
  if (!header) return false;
  const parts = header.split(",").reduce<Record<string, string>>((acc, part) => {
    const [key, value] = part.split("=");
    if (key && value) acc[key.trim()] = value.trim();
    return acc;
  }, {});
  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE) return false;

  const expected = createHmac("sha256", secret).update(`${parts.t}.${body}`).digest("hex");
  const given = parts.v1;
  if (expected.length !== given.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(given));
}

type Event = {
  type: string;
  data: {
    object: {
      client_reference_id?: string | null;
      subscription?: string | null;
      status?: string;
      current_period_end?: number;
      metadata?: Record<string, string> | null;
    };
  };
};

/** The Clerk user the event is about, from the fields checkout stamped on it. */
function userIdOf(object: Event["data"]["object"]): string | null {
  const id = object.metadata?.userId ?? object.client_reference_id ?? null;
  return typeof id === "string" && id ? id : null;
}

export async function POST(request: Request) {
  const secret = stripeWebhookSecret();
  // A deployment without a webhook secret cannot grant anything, and accepting
  // unverified events would be worse than ignoring them.
  if (!secret) return Response.json({ error: "webhook not configured" }, { status: 503 });

  const body = await request.text();
  if (!(await verified(body, request.headers.get("stripe-signature"), secret))) {
    return Response.json({ error: "bad signature" }, { status: 400 });
  }

  let event: Event;
  try {
    event = JSON.parse(body) as Event;
  } catch {
    return Response.json({ error: "bad payload" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const userId = userIdOf(event.data.object);
        if (userId) await grantPass(userId, provisionalUntil());
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const object = event.data.object;
        const userId = userIdOf(object);
        if (!userId) break;
        const live = object.status === "active" || object.status === "trialing";
        const periodEnd =
          typeof object.current_period_end === "number"
            ? object.current_period_end * 1000
            : null;
        if (live && periodEnd) await grantPass(userId, periodEnd);
        else if (!live) await revokePass(userId);
        break;
      }
      case "customer.subscription.deleted": {
        const userId = userIdOf(event.data.object);
        if (userId) await revokePass(userId);
        break;
      }
      default:
        // Everything else is acknowledged and ignored, so Stripe stops retrying.
        break;
    }
  } catch (error) {
    // A store failure must be retried by Stripe, not swallowed: 500 asks for it.
    console.error("[stripe] webhook handling failed", error);
    return Response.json({ error: "handling failed" }, { status: 500 });
  }

  return Response.json({ received: true });
}
