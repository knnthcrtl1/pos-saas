import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyScPwdDiscount,
  computeLineVat,
  computeOrderTotals,
  type OrderTotals,
  type OrderTotalsLine,
} from "./vat.js";

test("computeLineVat splits a VAT-inclusive amount 12% / net", () => {
  // ₱112.00 → ₱100.00 net + ₱12.00 VAT (the exact-division case).
  assert.deepEqual(computeLineVat(11200), { netOfVatCents: 10000, vatCents: 1200 });
});

test("computeLineVat rounds VAT to the nearest centavo", () => {
  // ₱100.00 incl: VAT = 10000 × 12/112 = 1071.43 → 1071; net = 8929.
  assert.deepEqual(computeLineVat(10000), { netOfVatCents: 8929, vatCents: 1071 });
});

test("computeLineVat handles zero", () => {
  assert.deepEqual(computeLineVat(0), { netOfVatCents: 0, vatCents: 0 });
});

test("computeLineVat rejects non-integer / negative cents", () => {
  assert.throws(() => computeLineVat(100.5), RangeError);
  assert.throws(() => computeLineVat(-1), RangeError);
});

test("applyScPwdDiscount strips VAT then takes 20% off the exempt base", () => {
  // ₱112.00 incl → exempt 100.00, 20% = 20.00, due 80.00 (VAT + 20% both removed).
  assert.deepEqual(applyScPwdDiscount(11200), {
    vatExemptCents: 10000,
    discountCents: 2000,
    netDueCents: 8000,
  });
});

test("applyScPwdDiscount rounds the discount on a non-exact base", () => {
  // ₱100.00 incl → exempt 8929, 20% = 1785.8 → 1786, due 7143.
  assert.deepEqual(applyScPwdDiscount(10000), {
    vatExemptCents: 8929,
    discountCents: 1786,
    netDueCents: 7143,
  });
});

test("computeOrderTotals: no SC/PWD holder → everything VATable, paid in full", () => {
  const lines: OrderTotalsLine[] = [
    { lineTotalCents: 10000, scPwdEligible: true },
    { lineTotalCents: 11200, scPwdEligible: true },
  ];
  const t = computeOrderTotals(lines);
  assert.equal(t.grossCents, 21200);
  assert.equal(t.totalDueCents, 21200);
  assert.equal(t.vatableSalesCents, 8929 + 10000);
  assert.equal(t.vatAmountCents, 1071 + 1200);
  assert.equal(t.vatExemptSalesCents, 0);
  assert.equal(t.scPwdDiscountCents, 0);
  assert.equal(t.zeroRatedSalesCents, 0);
});

test("computeOrderTotals: SC/PWD applies to eligible lines only", () => {
  // One eligible ₱112 line + one excluded (alcohol) ₱112 line, with a cardholder.
  const lines: OrderTotalsLine[] = [
    { lineTotalCents: 11200, scPwdEligible: true },
    { lineTotalCents: 11200, scPwdEligible: false },
  ];
  const t = computeOrderTotals(lines, { idNumber: "SC-123", name: "Juan" });
  // Eligible: exempt 10000, discount 2000, due 8000.
  assert.equal(t.vatExemptSalesCents, 10000);
  assert.equal(t.scPwdDiscountCents, 2000);
  // Excluded stays VATable and paid in full.
  assert.equal(t.vatableSalesCents, 10000);
  assert.equal(t.vatAmountCents, 1200);
  assert.equal(t.grossCents, 22400);
  assert.equal(t.totalDueCents, 8000 + 11200);
});

test("computeOrderTotals: empty order is all zeros", () => {
  const t = computeOrderTotals([], { idNumber: "SC-1", name: "A" });
  assert.deepEqual(t, {
    grossCents: 0,
    vatableSalesCents: 0,
    vatAmountCents: 0,
    vatExemptSalesCents: 0,
    zeroRatedSalesCents: 0,
    scPwdDiscountCents: 0,
    totalDueCents: 0,
  } satisfies OrderTotals);
});

test("computeOrderTotals: breakdown invariant holds across mixed line sets", () => {
  const eligibilities = [true, false];
  const amounts = [1, 99, 100, 11200, 12345, 999, 55555];
  for (const scPwd of [null, { idNumber: "SC-9", name: "Z" }]) {
    for (const a of amounts) {
      for (const b of amounts) {
        for (const ea of eligibilities) {
          for (const eb of eligibilities) {
            const t = computeOrderTotals(
              [
                { lineTotalCents: a, scPwdEligible: ea },
                { lineTotalCents: b, scPwdEligible: eb },
              ],
              scPwd,
            );
            assert.equal(
              t.totalDueCents,
              t.vatableSalesCents +
                t.vatAmountCents +
                t.vatExemptSalesCents -
                t.scPwdDiscountCents,
              `invariant broke for a=${a} b=${b} ea=${ea} eb=${eb} scPwd=${Boolean(scPwd)}`,
            );
            assert.equal(t.grossCents, a + b);
          }
        }
      }
    }
  }
});
