/**
 * Money is always represented as integer centavos (PHP minor units). Never use
 * floats for money elsewhere in the codebase — all arithmetic and rounding is
 * confined here. 10000 centavos === ₱100.00.
 */

/** Integer centavos (e.g. 10500 === ₱105.00). */
export type Cents = number;

/** Single-currency MVP: Philippine Peso. */
export const CURRENCY = "PHP";

/** Throws if `n` is not a non-negative integer amount of centavos. */
export function assertCents(n: number): asserts n is Cents {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(`Invalid Cents value: ${n} (must be a non-negative integer)`);
  }
}

/** unitPrice × qty. `qty` must be a non-negative integer. */
export function lineTotal(unitPrice: Cents, qty: number): Cents {
  assertCents(unitPrice);
  if (!Number.isInteger(qty) || qty < 0) {
    throw new RangeError(`Invalid quantity: ${qty} (must be a non-negative integer)`);
  }
  return unitPrice * qty;
}

/** Sum a list of centavo amounts. */
export function sum(amounts: readonly Cents[]): Cents {
  let total = 0;
  for (const amount of amounts) {
    assertCents(amount);
    total += amount;
  }
  return total;
}

/**
 * Format centavos for display, e.g. 10500 → "₱105.00".
 * Uses the ₱ symbol explicitly so output is stable across ICU builds.
 */
export function formatMoney(cents: Cents): string {
  assertCents(cents);
  const pesos = Math.floor(cents / 100);
  const centavos = cents % 100;
  const grouped = pesos.toLocaleString("en-PH");
  return `₱${grouped}.${centavos.toString().padStart(2, "0")}`;
}
