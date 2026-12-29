import { Hono } from "hono";
import { z } from "zod";
import { DELIVERY_FEE, db } from "./db";
import {
  computeTotals,
  countSinglePens,
  isPriceLockActive,
  lastSinglePenDispatch,
  unitPriceFor,
} from "./lib/pricing";
import { fromPence, toPence } from "./lib/money";
import type { Order, OrderLine } from "./types";

type Env = { Variables: { userId: string } };

export const app = new Hono<Env>();

/** Referrer reward: GBP 5 credit when the friend's FIRST order is paid. */
const REFERRAL_REWARD_PENCE = 500n;
/** Shared secret the payment provider sends with every webhook (mock). */
export const WEBHOOK_SECRET = "test-secret";

// Auth (mock): the logged-in user's id arrives in the x-user-id header
app.use("/orders/*", async (c, next) => {
  const userId = c.req.header("x-user-id");
  if (!userId || !db.users.some((u) => u.id === userId)) {
    return c.json({ error: "Unauthorised" }, 401);
  }
  c.set("userId", userId);
  await next();
});
app.use("/orders", async (c, next) => {
  const userId = c.req.header("x-user-id");
  if (!userId || !db.users.some((u) => u.id === userId)) {
    return c.json({ error: "Unauthorised" }, 401);
  }
  c.set("userId", userId);
  await next();
});

// Products
app.get("/products", (c) => c.json({ data: db.products }));

// Place an order
const createOrderSchema = z.object({
  lines: z
    .array(
      z.object({
        productId: z.number().int().positive().safe(),
        quantity: z.number().int().positive().safe(),
      }),
    )
    .min(1),
});

app.post("/orders", async (c) => {
  const userId = c.get("userId");
  const parsed = createOrderSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid body" }, 400);

  const history = db.orders.filter((o) => o.userId === userId);
  const now = new Date();
  const lockActive = countSinglePens(parsed.data.lines, db.products) === 1 &&
    isPriceLockActive(lastSinglePenDispatch(history, db.products), now);

  const lines: OrderLine[] = [];
  for (const l of parsed.data.lines) {
    const product = db.products.find((p) => p.id === l.productId);
    if (!product) return c.json({ error: `Unknown product ${l.productId}` }, 400);
    lines.push({
      productId: product.id,
      quantity: l.quantity,
      unitPrice: unitPriceFor(product, lockActive),
    });
  }

  const totals = computeTotals(lines, db.products, DELIVERY_FEE);
  const order: Order = {
    id: db.nextOrderId++,
    userId,
    status: "pending",
    lines,
    ...totals,
    createdAt: now,
    dispatchedAt: null,
    paymentId: null,
  };
  db.orders.push(order);
  return c.json({ data: order }, 201);
});

// View one order
app.get("/orders/:id", (c) => {
  const id = Number(c.req.param("id"));
  const order = db.orders.find((o) => o.id === id && o.userId === c.get("userId"));
  if (!order) return c.json({ error: "Not found" }, 404);
  return c.json({ data: order });
});

// Payment provider webhook
// Providers retry webhooks (timeouts, network errors), so the same event can
// arrive more than once.
const webhookSchema = z.object({
  orderId: z.number().int().positive().safe(),
  paymentId: z.string().min(1),
  status: z.enum(["paid", "failed"]),
});

app.post("/webhooks/payment", async (c) => {
  if (c.req.header("x-webhook-secret") !== WEBHOOK_SECRET) {
    return c.json({ error: "Unauthorised" }, 401);
  }
  const parsed = webhookSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Invalid body" }, 400);

  const order = db.orders.find((o) => o.id === parsed.data.orderId);
  if (!order) return c.json({ error: "Not found" }, 404);

  if (parsed.data.status === "paid") {
    const { paymentId } = parsed.data;
    // A repeat delivery is successful but must not repeat the side effects.
    if (order.paymentId === paymentId &&
        (order.status === "paid" || order.status === "dispatched")) {
      return c.json({ ok: true });
    }
    // Never attach one provider payment to two orders or overwrite a paid order.
    if (order.status !== "pending" || order.paymentId !== null ||
        db.orders.some((o) => o.id !== order.id && o.paymentId === paymentId)) {
      return c.json({ error: "Conflicting payment" }, 409);
    }

    // Check prior successful payment before changing this order. A dispatched
    // order counts too, and an unpaid/cancelled attempt does not earn credit.
    const firstPaidOrder = !db.orders.some((o) =>
      o.userId === order.userId && o.id !== order.id &&
      (o.status === "paid" || o.status === "dispatched" || o.paymentId !== null),
    );

    order.status = "paid";
    order.paymentId = paymentId;

    const customer = db.users.find((u) => u.id === order.userId);
    if (firstPaidOrder && customer?.referredBy) {
      const referrer = db.users.find((u) => u.id === customer.referredBy);
      if (referrer) {
        referrer.credit = fromPence(toPence(referrer.credit) + REFERRAL_REWARD_PENCE);
      }
    }
  }
  // A failed payment leaves a pending order available for another attempt.
  // A late failed event must not undo a successful payment or dispatch.
  return c.json({ ok: true });
});
