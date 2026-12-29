import type { Money, Order, OrderLine, Product } from "../types";
import { fromPence, toPence } from "./money";

/** A single pen keeps the lower price if it's reordered within this many days. */
export const PRICE_LOCK_DAYS = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When the customer's most recent single-pen order was dispatched, or null if
 * they have never had one dispatched.
 */
export function lastSinglePenDispatch(
  orders: Order[],
  products: Product[],
): Date | null {
  let latest: Date | null = null;
  for (const order of orders) {
    if (
      order.dispatchedAt !== null &&
      countSinglePens(order.lines, products) === 1 &&
      (latest === null || order.dispatchedAt > latest)
    ) {
      latest = order.dispatchedAt;
    }
  }
  return latest;
}

/** Accessories may accompany a single pen; two pen units are not a single pen. */
export function countSinglePens(
  lines: Pick<OrderLine, "productId" | "quantity">[],
  products: Product[],
): number {
  const singlePenIds = new Set(products.filter((p) => p.singlePen).map((p) => p.id));
  return lines.reduce(
    (total, line) => total + (singlePenIds.has(line.productId) ? line.quantity : 0),
    0,
  );
}

/**
 * Price-lock rule: the lock lasts exactly 25 days (25 x 24 hours) from the
 * moment the last single pen was dispatched. Ordering at any point before
 * that moment gets the lock price; at or after it, the standard price.
 */
export function isPriceLockActive(
  lastDispatch: Date | null,
  now: Date,
): boolean {
  if (!lastDispatch) return false;
  const elapsed = now.getTime() - lastDispatch.getTime();
  return elapsed >= 0 && elapsed < PRICE_LOCK_DAYS * DAY_MS;
}

/** The price a customer pays for one unit of `product` right now. */
export function unitPriceFor(product: Product, lockActive: boolean): Money {
  if (product.singlePen && lockActive && product.lockPrice) {
    return product.lockPrice;
  }
  return product.standardPrice;
}

export type Totals = {
  subtotal: Money;
  vat: Money;
  delivery: Money;
  total: Money;
};

/**
 * Order totals. All prices INCLUDE VAT (UK retail), so `vat` is the VAT
 * contained in the subtotal, for the invoice - it is not added on top.
 * total = subtotal + delivery. Every value is a string with 2 decimals.
 */
export function computeTotals(
  lines: OrderLine[],
  products: Product[],
  delivery: Money,
): Totals {
  let subtotal = 0n;
  let standardRatedGross = 0n;
  for (const line of lines) {
    const product = products.find((p) => p.id === line.productId);
    if (!product) throw new Error(`Unknown product ${line.productId}`);
    const lineTotal = toPence(line.unitPrice) * BigInt(line.quantity);
    subtotal += lineTotal;
    if (product.vatRate === 20) standardRatedGross += lineTotal;
  }

  // 20% VAT in a VAT-inclusive price is one sixth of the gross amount.
  // Round the combined standard-rated VAT to the nearest penny (half up).
  const vat = (standardRatedGross + 3n) / 6n;
  return {
    subtotal: fromPence(subtotal),
    vat: fromPence(vat),
    delivery,
    total: fromPence(subtotal + toPence(delivery)),
  };
}
