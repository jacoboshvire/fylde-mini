# Fylde Mini – developer take-home

This is the supplied Hono/Zod API with the pricing, order-access and payment regressions fixed, plus the dispatch-date function implemented. The original starter commit is retained in the Git history.

## Run locally

Use Node 18+ and a pnpm version compatible with your Node version (verified here with Node 24 and pnpm 11).

```sh
pnpm install
pnpm test
pnpm check-types
pnpm dev
```

The API runs on http://localhost:3002. The data and authentication are deliberately mocked; this is not suitable for deployment with actual patient data.

## Changes

- Calculate VAT contained in VAT-inclusive prices and add the delivery charge numerically, with exact two-decimal money formatting using integer pence.
- Find the most recent dispatched order containing exactly one pen, and apply the lower price only to a qualifying single-pen order within the 25×24-hour window.
- Reject non-positive, fractional and unsafe-integer quantities before writing an order.
- Scope individual order reads to the authenticated customer, returning the same 404 for a missing or another customer’s order.
- Credit a referral only on the customer's first successful payment; repeat webhooks are acknowledged without repeating the credit or reverting a dispatch. Conflicting payment identities are rejected.
- Calculate the dispatch date in Europe/London, respecting the noon cutoff, weekends and supplied closure dates.

## Assumptions

- A single-pen order contains exactly one unit of a single-pen product, even if accompanied by non-pen items. The mock treats the most recent qualifying dispatch as the basis for the next eligible order's price. A separate one-use entitlement/reservation for concurrent or repeated pre-dispatch purchases is not modelled; confirm this with the product owner before production use.
- The referral reward is triggered by the first successfully paid order, irrespective of abandoned or unpaid earlier orders. A later paid order or webhook retry cannot earn it again.
- A failed payment leaves the order pending so the customer may retry. An already paid or dispatched order is never downgraded. A conflicting or cancelled-order payment needs reconciliation rather than being silently applied.
- VAT is the amount contained in merchandise subtotal, as specified in the starter comment; the delivery fee is added separately. VAT is rounded once on the combined 20%-rated merchandise gross.
- The closure list contains UK calendar dates. Invalid approval Date objects are outside the documented input contract.

## Verification

Original tests: 5 passed, 9 failed (5 of those were the dispatch stub).

After changes: all 36 tests pass, including 22 additional regression cases. TypeScript check passes. The dispatch tests also pass with the host timezone set to America/New_York.

```sh
TZ=America/New_York pnpm exec vitest run test/dispatch.test.ts
```

## Production follow-up

The in-memory implementation has no transaction boundary across processes. In PostgreSQL I would use a transaction and unique constraints for provider event/payment IDs and referral entitlements, with row-level locking or an atomic conditional update. I would replace the mock identity header and webhook secret with verified authentication and provider-signed events, and add reconciliation and privacy-conscious audit logging. I have not added dependencies for dispatch or tried to turn this exercise into a full production pharmacy.
