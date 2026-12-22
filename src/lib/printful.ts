import "server-only";

/** The few calls to Printful's API the shop needs. The key lives in PRINTFUL_API_KEY only: this repository is public. */

export type PrintfulOrder = { id: number; external_id: string | null; status: string; costs?: { currency: string; total: string | null } };
export type NewOrder = {
  external_id: string;
  recipient: { name: string; address1: string; address2?: string; city: string; state_code?: string; country_code: string; zip: string; email?: string; phone?: string };
  items: { external_id: string; variant_id: number; quantity: number; retail_price: string; name: string; files: { type: string; url: string }[] }[];
  retail_costs: { currency: string; subtotal: string; shipping: string; discount: string; tax: string };
  packing_slip: { email: string; store_name: string; message: string };
};

export const printfulReady = () => !!process.env.PRINTFUL_API_KEY;

class PrintfulError extends Error {
  constructor(readonly status: number, message: string) {
    super(`Printful ${status}: ${message}`);
  }
}

async function call<T>(path: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(`https://api.printful.com${path}`, {
    method: init?.method ?? "GET",
    headers: {
      authorization: `Bearer ${process.env.PRINTFUL_API_KEY}`,
      "content-type": "application/json",
      // only an account-wide key needs to say which shop it means
      ...(process.env.PRINTFUL_STORE_ID ? { "X-PF-Store-Id": process.env.PRINTFUL_STORE_ID } : {}),
    },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  const data = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
  if (!res.ok) throw new PrintfulError(res.status, data?.error?.message ?? (typeof data?.result === "string" ? data.result : res.statusText));
  return data?.result as T;
}

/** The order made for this payment, if there is one. */
export async function findOrder(externalId: string): Promise<PrintfulOrder | null> {
  try {
    return await call<PrintfulOrder>(`/orders/@${externalId}`);
  } catch (e) {
    if (e instanceof PrintfulError && e.status === 404) return null;
    throw e;
  }
}

/** A draft costs nothing and waits in Printful's dashboard; with `confirm` it is paid for and printed. */
export async function createOrder(order: NewOrder, confirm: boolean): Promise<PrintfulOrder> {
  try {
    return await call<PrintfulOrder>(`/orders?confirm=${confirm}`, { method: "POST", body: order });
  } catch (e) {
    // two runs at once: Printful refuses the second order with the same number, and the first one is the order
    const other = e instanceof PrintfulError && e.status === 400 ? await findOrder(order.external_id).catch(() => null) : null;
    if (other) return other;
    throw e;
  }
}
