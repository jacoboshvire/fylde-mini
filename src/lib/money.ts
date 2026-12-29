import type { Money } from "../types";

/** Money in this mock is a non-negative decimal string, always two places. */
export function toPence(value: Money): bigint {
  if (!/^\d+\.\d{2}$/.test(value)) throw new Error("Invalid money amount");
  return BigInt(value.replace(".", ""));
}

export function fromPence(pence: bigint): Money {
  return `${pence / 100n}.${String(pence % 100n).padStart(2, "0")}`;
}
