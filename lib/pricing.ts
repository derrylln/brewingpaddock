/**
 * The paddock pass price, in the two currencies it is quoted in: US dollars for
 * the headline and rupiah for Indonesian visitors, whose cards are charged in
 * IDR. Both amounts come from the environment, so a price change is a Vercel
 * variable and a redeploy rather than a code edit.
 *
 * This is display only. Nothing here takes a payment or holds a card detail —
 * it is the number the paywall and `/unlock` show.
 */
export type PassCurrency = "USD" | "IDR";

const FALLBACK_AMOUNT: Record<PassCurrency, number> = {
  USD: 2.99,
  IDR: 49000,
};

/** The configured amount, or the fallback when it is unset or unreadable. */
function amount(currency: PassCurrency): number {
  const raw = process.env[`PASS_PRICE_${currency}`]?.trim();
  if (!raw) return FALLBACK_AMOUNT[currency];
  const value = Number(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(value) && value > 0 ? value : FALLBACK_AMOUNT[currency];
}

/** Grouped in Indonesian style (Rp 49.000) without depending on ICU data. */
function rupiah(value: number): string {
  return `Rp ${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

export type PassPrice = {
  usd: string;
  idr: string;
  /** One line for a paywall: "$2.99 USD · Rp 49.000 IDR". */
  line: string;
};

export function passPrice(): PassPrice {
  const usd = `$${amount("USD").toFixed(2)}`;
  const idr = rupiah(amount("IDR"));
  return { usd, idr, line: `${usd} USD · ${idr} IDR` };
}
