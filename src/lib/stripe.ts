import "server-only";
import Stripe from "stripe";

/**
 * The live key when there is one, otherwise the test key, with which nobody is ever charged. Both live in environment
 * variables only: this repository is public.
 */
const key = () => process.env.STRIPE_SECRET_KEY || process.env.STRIPE_TEST_SECRET_KEY || null;

export function stripe(): Stripe | null {
  const k = key();
  return k ? new Stripe(k) : null;
}
/** True while payments are only pretend. */
export const stripeIsTest = () => /^(sk|rk)_test_/.test(key() ?? "");
