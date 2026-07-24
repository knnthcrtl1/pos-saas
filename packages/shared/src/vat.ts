/**
 * Philippine VAT (12%) and Senior-Citizen / PWD discount math. Pure functions on
 * integer `Cents` — the single source of truth for this computation so orders,
 * gateway, and web never reimplement it (and can never drift).
 *
 * BIR sequence for an SC/PWD sale: the VAT is stripped FIRST (the sale becomes
 * VAT-exempt), THEN 20% is deducted from that VAT-exempt base. Alcohol and
 * tobacco are excluded from the discount (flagged per line via `scPwdEligible`).
 *
 * Prices in this system are VAT-inclusive (standard PH retail), so a ₱112 line
 * carries ₱100 net + ₱12 VAT. Rounding is to the nearest centavo (`Math.round`);
 * all amounts are non-negative so half-up is unambiguous.
 */
import { assertCents, type Cents } from "./money.js";
import type { ScPwdHolder } from "./dto.js";

/** Philippine VAT rate, percent. */
export const VAT_RATE_PERCENT = 12;

/** Senior Citizen / PWD statutory discount, percent, off the VAT-exempt base. */
export const SC_PWD_DISCOUNT_PERCENT = 20;

/**
 * Split a VAT-inclusive amount into its net-of-VAT and VAT components.
 * `vat = round(incl × 12 / 112)`, `net = incl − vat`.
 */
export function computeLineVat(inclusiveCents: Cents): {
  netOfVatCents: Cents;
  vatCents: Cents;
} {
  assertCents(inclusiveCents);
  const vatCents = Math.round(
    (inclusiveCents * VAT_RATE_PERCENT) / (100 + VAT_RATE_PERCENT),
  );
  return { netOfVatCents: inclusiveCents - vatCents, vatCents };
}

/**
 * SC/PWD line computation: strip VAT to get the VAT-exempt base, then take 20%
 * off that base. Returns the exempt base, the discount granted, and the net
 * amount due (`exempt − discount`).
 */
export function applyScPwdDiscount(inclusiveCents: Cents): {
  vatExemptCents: Cents;
  discountCents: Cents;
  netDueCents: Cents;
} {
  const { netOfVatCents } = computeLineVat(inclusiveCents);
  const discountCents = Math.round(
    (netOfVatCents * SC_PWD_DISCOUNT_PERCENT) / 100,
  );
  return {
    vatExemptCents: netOfVatCents,
    discountCents,
    netDueCents: netOfVatCents - discountCents,
  };
}

/** One order line for totals: its VAT-inclusive total and SC/PWD eligibility. */
export interface OrderTotalsLine {
  /** VAT-inclusive line total: (unit price + option deltas) × quantity. */
  lineTotalCents: Cents;
  /** false for alcohol/tobacco — excluded from the SC/PWD discount. */
  scPwdEligible: boolean;
}

/** Full BIR-shaped money breakdown for an order. */
export interface OrderTotals {
  /** Undiscounted, VAT-inclusive sum of all lines. */
  grossCents: Cents;
  /** Net-of-VAT sales from VATable (non-exempt) lines. */
  vatableSalesCents: Cents;
  /** 12% VAT charged on the VATable lines. */
  vatAmountCents: Cents;
  /** Net-of-VAT sales from SC/PWD-eligible lines, before the 20% discount. */
  vatExemptSalesCents: Cents;
  /** Zero-rated sales — always 0 in this MVP. */
  zeroRatedSalesCents: Cents;
  /** Total 20% SC/PWD discount granted. */
  scPwdDiscountCents: Cents;
  /** Amount the customer actually pays. */
  totalDueCents: Cents;
}

/**
 * Compute the full VAT + discount breakdown for an order. When `scPwd` is
 * present, eligible lines become VAT-exempt and get 20% off; every other line
 * (excluded, or when no SC/PWD holder is given) is a normal VATable sale paid in
 * full. Invariant: `totalDue = vatableSales + vatAmount + vatExempt − discount`.
 */
export function computeOrderTotals(
  lines: readonly OrderTotalsLine[],
  scPwd?: ScPwdHolder | null,
): OrderTotals {
  const applyDiscount = Boolean(scPwd);
  let grossCents = 0;
  let vatableSalesCents = 0;
  let vatAmountCents = 0;
  let vatExemptSalesCents = 0;
  let scPwdDiscountCents = 0;
  let totalDueCents = 0;

  for (const line of lines) {
    assertCents(line.lineTotalCents);
    grossCents += line.lineTotalCents;

    if (applyDiscount && line.scPwdEligible) {
      const { vatExemptCents, discountCents, netDueCents } = applyScPwdDiscount(
        line.lineTotalCents,
      );
      vatExemptSalesCents += vatExemptCents;
      scPwdDiscountCents += discountCents;
      totalDueCents += netDueCents;
    } else {
      const { netOfVatCents, vatCents } = computeLineVat(line.lineTotalCents);
      vatableSalesCents += netOfVatCents;
      vatAmountCents += vatCents;
      totalDueCents += line.lineTotalCents;
    }
  }

  return {
    grossCents,
    vatableSalesCents,
    vatAmountCents,
    vatExemptSalesCents,
    zeroRatedSalesCents: 0,
    scPwdDiscountCents,
    totalDueCents,
  };
}
