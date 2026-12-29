import { describe, expect, it } from "vitest";
import { db, resetDb } from "../src/db";
import { computeTotals, isPriceLockActive, lastSinglePenDispatch } from "../src/lib/pricing";

import type { Order } from "../src/types";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2027-01-20T10:00:00Z");

describe("isPriceLockActive", () => {
  it("is off when there was no previous single pen", () => {
    expect(isPriceLockActive(null, now)).toBe(false);
  });
  it("is on 24 days after dispatch", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 24 * DAY), now)).toBe(true);
  });
  it("is off 25 days and 1 hour after dispatch", () => {
    const dispatched = new Date(now.getTime() - 25 * DAY - 60 * 60 * 1000);
    expect(isPriceLockActive(dispatched, now)).toBe(false);
  });
});

describe("computeTotals", () => {
  resetDb();

  it("adds delivery to a zero-VAT order", () => {
    const t = computeTotals(
      [{ productId: 1, quantity: 1, unitPrice: "109.00" }],
      db.products,
      "4.99",
    );
    expect(t).toEqual({
      subtotal: "109.00",
      vat: "0.00",
      delivery: "4.99",
      total: "113.99",
    });
  });

  it("works out the VAT included in a 20% item", () => {
    const t = computeTotals(
      [{ productId: 3, quantity: 1, unitPrice: "12.00" }],
      db.products,
      "4.99",
    );
    expect(t.vat).toBe("2.00");
    expect(t.total).toBe("16.99");
  });
});

describe("price lock regression cases", () => {
  it("expires at exactly 25 days, not before", () => {
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY + 1), now)).toBe(true);
    expect(isPriceLockActive(new Date(now.getTime() - 25 * DAY), now)).toBe(false);
  });

  it("does not treat a future dispatch as an active lock", () => {
    expect(isPriceLockActive(new Date(now.getTime() + 1), now)).toBe(false);
  });

  it("uses the most recent eligible dispatch regardless of insertion order", () => {
    resetDb();
    const makeOrder = (id: number, dispatchedAt: Date | null, quantity: number, productId = 1): Order => ({
      id, userId: "u_alice", status: dispatchedAt ? "dispatched" : "pending",
      lines: [{ productId, quantity, unitPrice: "149.00" }],
      subtotal: "149.00", vat: "0.00", delivery: "4.99", total: "153.99",
      createdAt: now, dispatchedAt, paymentId: null,
    });
    const old = new Date(now.getTime() - 30 * DAY);
    const recent = new Date(now.getTime() - 2 * DAY);
    expect(lastSinglePenDispatch([
      makeOrder(1, old, 1), makeOrder(2, recent, 1),
      makeOrder(3, now, 2), makeOrder(4, now, 1, 3), makeOrder(5, null, 1),
    ], db.products)).toEqual(recent);
    expect(lastSinglePenDispatch([makeOrder(3, now, 2)], db.products)).toBeNull();
  });

  it("includes VAT rather than adding it and rounds mixed orders in pence", () => {
    resetDb();
    expect(computeTotals([
      { productId: 1, quantity: 1, unitPrice: "109.00" },
      { productId: 3, quantity: 2, unitPrice: "12.00" },
      { productId: 4, quantity: 1, unitPrice: "3.50" },
    ], db.products, "4.99")).toEqual({
      subtotal: "136.50", vat: "4.58", delivery: "4.99", total: "141.49",
    });
  });

  it("returns a fixed two-decimal total even for whole pounds", () => {
    expect(computeTotals([{ productId: 3, quantity: 1, unitPrice: "5.01" }], db.products, "4.99").total).toBe("10.00");
  });
});
