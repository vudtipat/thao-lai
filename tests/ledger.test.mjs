import { makeDemo } from "./fixtures/demo-ledger.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COLUMNS,
  installmentPaid,
  isDue,
  monthDiff,
  paymentKey,
  parseSheetRows,
  shiftMonth,
  summary,
  validateItem,
  validateLedger,
} from "../lib/ledger.ts";

const base = {
  id: "test",
  name: "รายการทดสอบ",
  type: "recurring",
  amount: 100,
  startMonth: "2026-12",
  totalMonths: 0,
  paidMonths: 0,
  dueDay: 5,
  note: "",
};
const ledger = (items, payments = {}) => ({
  version: 1,
  items,
  payments,
  isDemo: false,
});
test("recurring items start on the selected month and recur across years", () => {
  assert.equal(isDue(base, "2026-11"), false);
  assert.equal(isDue(base, "2026-12"), true);
  assert.equal(isDue(base, "2028-01"), true);
});
test("one-off reimbursement only appears in its own month", () => {
  const item = { ...base, type: "oneoff" };
  assert.equal(isDue(item, "2026-11"), false);
  assert.equal(isDue(item, "2026-12"), true);
  assert.equal(isDue(item, "2027-01"), false);
});
test("installments stop after the exact remaining count", () => {
  const item = { ...base, type: "installment", totalMonths: 12, paidMonths: 9 };
  assert.equal(isDue(item, "2026-12"), true);
  assert.equal(isDue(item, "2027-02"), true);
  assert.equal(isDue(item, "2027-03"), false);
});
test("fully paid installments do not create new obligations", () => {
  assert.equal(
    isDue(
      { ...base, type: "installment", totalMonths: 12, paidMonths: 12 },
      "2026-12",
    ),
    false,
  );
});
test("calendar navigation handles December, January, and leap years", () => {
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2028-02", 12), "2029-02");
  assert.equal(monthDiff("2026-12", "2027-02"), 2);
});
test("money totals use cents without floating point drift", () => {
  const result = summary(
    ledger(
      [
        { ...base, amount: 0.1 },
        { ...base, id: "other", amount: 0.2 },
      ],
      { [paymentKey("test", "2026-12")]: "2026-12-05T00:00:00Z" },
    ),
    "2026-12",
  );
  assert.equal(result.total, 0.3);
  assert.equal(result.received, 0.1);
  assert.equal(result.remaining, 0.2);
});
test("payments for another month do not mark the current month paid", () => {
  assert.equal(
    summary(
      ledger([base], {
        [paymentKey("test", "2026-12")]: "2026-12-05T00:00:00Z",
      }),
      "2027-01",
    ).received,
    0,
  );
});
test("missed installments stay unpaid instead of advancing with the calendar", () => {
  const item = { ...base, type: "installment", totalMonths: 12, paidMonths: 3 };
  const payments = { [paymentKey(item.id, "2027-02")]: "2027-02-05T00:00:00Z" };
  assert.equal(installmentPaid(item, payments, "2027-01"), 3);
  assert.equal(installmentPaid(item, payments, "2027-02"), 4);
  assert.equal(installmentPaid(item, payments, "2027-12"), 4);
});
test("sheet parser maps reordered headers, empty rows, and explicit paid months", () => {
  const parsed = parseSheetRows([
    ["name", "id", "amount", "type", "startMonth", "paidFor"],
    ["อาหาร", "food", "3,000", "recurring", "2026-12", "2026-12;2027-01"],
    [],
  ]);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].amount, 3000);
  assert.equal(summary(parsed, "2026-12").remaining, 0);
  assert.equal(parsed.isDemo, false);
});
test("sheet parser rejects duplicates and reports the actual row", () => {
  const row = ["food", "อาหาร", "recurring", 3000, "2026-12"];
  assert.throws(() => parseSheetRows([COLUMNS, row, row]), /แถว 3.*id ซ้ำ/);
});
test("invalid remote data fails as a whole instead of showing partial totals", () => {
  assert.throws(
    () =>
      parseSheetRows([
        COLUMNS,
        ["ok", "อาหาร", "recurring", 3000, "2026-12"],
        ["bad", "รถ", "installment", -10, "2026-12"],
      ]),
    /แถว 3/,
  );
  assert.throws(() => parseSheetRows([["name", "amount"]]), /ไม่พบคอลัมน์ id/);
  assert.throws(
    () =>
      parseSheetRows([
        COLUMNS,
        ["one", "ฝากซื้อ", "oneoff", 100, "2026-12", 0, 0, 5, "", "2027-01"],
      ]),
    /paidFor/,
  );
});
test("validation rejects invalid months, impossible progress, and invalid precision", () => {
  for (const item of [
    { ...base, startMonth: "2569-12" },
    { ...base, startMonth: "2026-13" },
    { ...base, amount: 1.001 },
    { ...base, dueDay: 32 },
    { ...base, type: "installment", totalMonths: 10, paidMonths: 11 },
    { ...base, amount: NaN },
  ])
    assert.throws(() => validateItem(item));
});
test("restoring validates the schema and drops payments outside the schedule", () => {
  assert.throws(() => validateLedger({ items: [] }));
  assert.throws(() => validateLedger(ledger([base, base])));
  assert.equal(
    Object.keys(
      validateLedger(
        ledger([{ ...base, type: "oneoff" }], {
          "test:2027-01": "2027-01-05T00:00:00Z",
        }),
      ).payments,
    ).length,
    0,
  );
});
test("example totals reconcile and backup round-trips without losing history", () => {
  const demo = makeDemo("2026-12");
  const s = summary(demo, "2026-12");
  assert.equal(s.total, 18450);
  assert.equal(s.received, 3600);
  assert.equal(s.remaining, 14850);
  assert.equal(s.items.length, 9);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(demo))), demo);
});
