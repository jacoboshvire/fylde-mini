import { beforeEach, describe, expect, it } from "vitest";
import { app, WEBHOOK_SECRET } from "../src/app";
import { db, resetDb } from "../src/db";

beforeEach(() => resetDb());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

describe("API", () => {
  it("lists products", async () => {
    const res = await app.request("/products");
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: unknown[] };
    expect(json.data.length).toBe(4);
  });

  it("refuses to place an order without a user", async () => {
    const res = await post("/orders", { lines: [{ productId: 1, quantity: 1 }] });
    expect(res.status).toBe(401);
  });

  it("places an order at the standard price for a first-time customer", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 1, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(201);
    const json = (await res.json()) as { data: { total: string; status: string } };
    expect(json.data.status).toBe("pending");
    expect(json.data.total).toBe("153.99");
  });

  it("rejects an unknown product", async () => {
    const res = await post(
      "/orders",
      { lines: [{ productId: 999, quantity: 1 }] },
      { "x-user-id": "u_alice" },
    );
    expect(res.status).toBe(400);
  });
});

describe("order and payment regressions", () => {
  const alice = { "x-user-id": "u_alice" };
  const bob = { "x-user-id": "u_bob" };
  const create = async (headers = bob, lines = [{ productId: 1, quantity: 1 }]) => {
    const response = await post("/orders", { lines }, headers);
    expect(response.status).toBe(201);
    return (await response.json() as { data: import("../src/types").Order }).data;
  };
  const pay = (orderId: number, paymentId: string, status = "paid") =>
    post("/webhooks/payment", { orderId, paymentId, status }, { "x-webhook-secret": WEBHOOK_SECRET });

  it("only returns an order to its owner (otherwise 404)", async () => {
    const order = await create();
    expect((await app.request(`/orders/${order.id}`, { headers: bob })).status).toBe(200);
    const other = await app.request(`/orders/${order.id}`, { headers: alice });
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: "Not found" });
    expect((await app.request(`/orders/${order.id}`)).status).toBe(401);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid quantity %s without creating an order", async (quantity) => {
      expect((await post("/orders", { lines: [{ productId: 1, quantity }] }, bob)).status).toBe(400);
      expect(db.orders).toHaveLength(0);
    },
  );

  it("only discounts a qualifying single pen, including when accessories accompany it", async () => {
    const prior = await create();
    const saved = db.orders.find((o) => o.id === prior.id)!;
    saved.status = "dispatched";
    saved.dispatchedAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
    expect((await create(bob, [{ productId: 1, quantity: 1 }, { productId: 4, quantity: 1 }])).lines[0]?.unitPrice).toBe("109.00");
    expect((await create(bob, [{ productId: 1, quantity: 2 }])).lines[0]?.unitPrice).toBe("149.00");
    const twoLines = await create(bob, [{ productId: 1, quantity: 1 }, { productId: 2, quantity: 1 }]);
    expect(twoLines.lines.map((l) => l.unitPrice)).toEqual(["149.00", "199.00"]);
    expect((await create(alice)).lines[0]?.unitPrice).toBe("149.00");
  });

  it("credits the referrer only once across duplicate webhooks and later orders", async () => {
    const first = await create();
    const second = await create();
    const referrer = db.users.find((u) => u.id === "u_alice")!;
    expect((await pay(first.id, "p1", "failed")).status).toBe(200);
    expect(referrer.credit).toBe("0.00");
    expect((await pay(first.id, "p1")).status).toBe(200);
    expect((await pay(first.id, "p1")).status).toBe(200);
    expect(referrer.credit).toBe("5.00");
    const saved = db.orders.find((o) => o.id === first.id)!;
    saved.status = "dispatched";
    expect((await pay(first.id, "p1")).status).toBe(200);
    expect(saved.status).toBe("dispatched");
    expect((await pay(second.id, "p2")).status).toBe(200);
    expect(referrer.credit).toBe("5.00");
  });

  it("does not count unpaid attempts as the first successful order", async () => {
    await create();
    const paid = await create();
    expect((await pay(paid.id, "p2")).status).toBe(200);
    expect(db.users.find((u) => u.id === "u_alice")?.credit).toBe("5.00");
  });

  it("rejects conflicting payments and ignores late failures", async () => {
    const first = await create();
    const second = await create();
    expect((await pay(first.id, "p1")).status).toBe(200);
    expect((await pay(first.id, "other")).status).toBe(409);
    expect((await pay(second.id, "p1")).status).toBe(409);
    expect((await pay(first.id, "p1", "failed")).status).toBe(200);
    expect(db.orders.find((o) => o.id === first.id)?.status).toBe("paid");
    expect(db.orders.find((o) => o.id === first.id)?.paymentId).toBe("p1");
    expect(db.orders.find((o) => o.id === second.id)?.status).toBe("pending");
    expect(db.users.find((u) => u.id === "u_alice")?.credit).toBe("5.00");
  });

  it("rejects a payment webhook with the wrong secret", async () => {
    const order = await create();
    expect((await post("/webhooks/payment", { orderId: order.id, paymentId: "p1", status: "paid" })).status).toBe(401);
    expect(db.orders[0]?.status).toBe("pending");
  });
});
