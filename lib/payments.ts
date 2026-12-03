/**
 * The paid pass, as a Stripe subscription and an entitlement in Redis.
 *
 * Checkout is Stripe-hosted: the browser is sent to Stripe's page, so no card
 * number ever touches this site and there is nothing to be PCI compliant about.
 * The webhook is the only thing that grants access — a successful redirect back
 * from Stripe proves nothing on its own, because a visitor can type that URL.
 *
 * The entitlement is keyed by Clerk's user id, which is what the checkout session
 * carries as `client_reference_id`, and it stores the subscription's paid-through
 * date. Reading it fails closed: a Redis outage locks the sheets, it does not
 * open them.
 *
 * Optional in exactly the way Clerk is. With no keys the site renders and the
 * owner still signs in; the offer simply says checkout is not open.
 */

import { auth } from "@clerk/nextjs/server";

import { redisCommand, redisConfig, redisCommands } from "@/lib/redis";

const STRIPE_API = "https://api.stripe.com/v1";
/** A subscription's own renewals arrive by webhook; this only bridges the gap. */
const PROVISIONAL_DAYS = 35;

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

export function stripeSecret(): string {
  return env("STRIPE_SECRET_KEY");
}

/** The monthly USD price, created on the Stripe dashboard. */
export function stripePriceId(): string {
  return env("STRIPE_PRICE_ID");
}

export function stripeWebhookSecret(): string {
  return env("STRIPE_WEBHOOK_SECRET");
}

/** Both halves are needed: a session to sell, a store to remember the buyer in. */
export function checkoutOpen(): boolean {
  return Boolean(stripeSecret() && stripePriceId() && redisConfig());
}

function passKey(userId: string): string {
  return `bp-pass:${userId}`;
}

/**
 * A Stripe call, form-encoded as Stripe requires. Failures are returned rather
 * than thrown so the route can turn them into a message instead of a 500.
 */
async function stripe(
  path: string,
  body: Record<string, string>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  const secret = stripeSecret();
  if (!secret) return { ok: false, error: "Stripe is not configured." };
  try {
    const res = await fetch(`${STRIPE_API}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(body).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await res.json()) as Record<string, unknown> & {
      error?: { message?: string };
    };
    if (!res.ok) {
      return { ok: false, error: data.error?.message ?? `Stripe answered ${res.status}` };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, error: "Stripe could not be reached." };
  }
}

/** A hosted subscription checkout, tagged with the Clerk user who is buying. */
export async function createCheckout(input: {
  userId: string;
  email: string | null;
  origin: string;
}): Promise<{ url: string } | { error: string }> {
  const price = stripePriceId();
  if (!price) return { error: "No Stripe price is configured." };

  const body: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": price,
    "line_items[0][quantity]": "1",
    success_url: `${input.origin}/unlock?pass=active`,
    cancel_url: `${input.origin}/pricing?pass=cancelled`,
    client_reference_id: input.userId,
    "metadata[userId]": input.userId,
    // Copied onto the subscription, so its renewals can be matched back to the
    // buyer without keeping a second mapping in the database.
    "subscription_data[metadata][userId]": input.userId,
    allow_promotion_codes: "true",
  };
  if (input.email) body.customer_email = input.email;

  const result = await stripe("/checkout/sessions", body);
  if (!result.ok) return { error: result.error };
  const url = result.data.url;
  if (typeof url !== "string") return { error: "Stripe returned no checkout URL." };
  return { url };
}

/** Paid-through date in milliseconds, or null when there is no pass. */
export async function passUntil(userId: string): Promise<number | null> {
  const config = redisConfig();
  if (!config) return null;
  try {
    const value = await redisCommand(config, ["GET", passKey(userId)]);
    if (typeof value !== "string" || !value) return null;
    // An operator-locked value ("revoked") and a past date both mean no pass.
    const until = Date.parse(value);
    return Number.isFinite(until) ? until : null;
  } catch (error) {
    console.error("[pass] could not read entitlement", error);
    return null;
  }
}

export async function grantPass(userId: string, untilMs: number): Promise<void> {
  const config = redisConfig();
  if (!config) return;
  const seconds = Math.max(60, Math.ceil((untilMs - Date.now()) / 1000));
  await redisCommands(config, [["SET", passKey(userId), new Date(untilMs).toISOString(), "EX", seconds]]);
}

export async function revokePass(userId: string): Promise<void> {
  const config = redisConfig();
  if (!config) return;
  await redisCommands(config, [["DEL", passKey(userId)]]);
}

/** Whether the signed-in Clerk account holds a live pass. */
export async function hasPass(): Promise<boolean> {
  try {
    const { userId } = await auth();
    if (!userId) return false;
    const until = await passUntil(userId);
    return until !== null && until > Date.now();
  } catch {
    return false;
  }
}

/**
 * The gap between Stripe taking the money and the subscription's own webhook
 * arriving. Access starts now and runs for a month; the renewal webhook then
 * sets the real paid-through date, and a cancellation query closes it early.
 */
export function provisionalUntil(): number {
  return Date.now() + PROVISIONAL_DAYS * 24 * 60 * 60 * 1000;
}
