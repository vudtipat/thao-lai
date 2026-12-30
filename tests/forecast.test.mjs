import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSheetRows,
  applyPaymentHistory,
  HISTORY_COLUMNS,
  summary,
  installmentPaid,
  installmentNumber,
  validateLedger,
} from "../lib/ledger.ts";

function source() {
  return [
    ["", "ยอดผ่อนรายเดือน", "ผ่อนแล้ว", "จำนวนทั้งหมด", "350"],
    ["Plan", "100", "1", "4", "20/12/69", "300"],
    ["Monthly", "200", "", "", "20/12/69"],
    ["Extra", "50", "", "", "", "", "", "2027-01", "oneoff"],
  ];
}
test("future months include recurring amounts and remaining installments but exclude a January-only purchase", () => {
  const ledger = parseSheetRows(source(), "2027-01");
  assert.equal(summary(ledger, "2027-01").total, 350);
  assert.equal(summary(ledger, "2027-02").total, 300);
  assert.equal(summary(ledger, "2027-03").total, 300);
  assert.equal(summary(ledger, "2027-04").total, 200);
  assert.equal(summary(ledger, "2028-01").total, 200);
  assert.equal(installmentNumber(ledger.items[0], "2027-02"), 3);
  assert.equal(installmentNumber(ledger.items[0], "2027-03"), 4);
});
test("previewing future months never changes paid counts, receipts or the actual open period", () => {
  const ledger = parseSheetRows(source(), "2027-01");
  const before = JSON.stringify(ledger);
  for (const month of ["2027-02", "2027-03", "2028-01"]) {
    assert.equal(summary(ledger, month).received, 0);
    assert.equal(installmentPaid(ledger.items[0], ledger.payments, month), 1);
  }
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(JSON.stringify(ledger), before);
});
test("a plan already paid in the open period still forecasts every remaining future installment", () => {
  const rows = source();
  rows[1][2] = "2";
  rows[1][4] = "20/1/70";
  rows[1][5] = "200";
  const ledger = parseSheetRows(rows, "2027-01");
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-02").total, 300);
  assert.equal(summary(ledger, "2027-03").total, 300);
  assert.equal(summary(ledger, "2027-04").total, 200);
});
test("future one-off purchases appear only in their explicitly assigned month", () => {
  const rows = source();
  rows[3][7] = "2027-03";
  const ledger = parseSheetRows(rows, "2027-01");
  assert.equal(summary(ledger, "2027-02").total, 300);
  assert.equal(summary(ledger, "2027-03").total, 350);
  assert.equal(summary(ledger, "2027-04").total, 200);
});
test("forecasts work with history and retain exact recorded amounts", () => {
  const rows = source();
  rows[1][2] = "2";
  const ledger = applyPaymentHistory(parseSheetRows(rows, "2027-01"), [
    HISTORY_COLUMNS,
    ["Plan", "2027-01", "20/1/70", "90"],
    ["Monthly", "2027-01", "20/1/70", "180"],
    ["Extra", "2027-01", "20/1/70", "50"],
  ]);
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-01").received, 320);
  assert.equal(summary(ledger, "2027-03").total, 300);
  assert.equal(summary(ledger, "2027-04").total, 200);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger))), ledger);
});
test("prepaid future installments do not consume the forecast allowance for an unpaid earlier period twice", () => {
  const rows = source();
  rows[1][2] = "2";
  const ledger = applyPaymentHistory(parseSheetRows(rows, "2027-01"), [
    HISTORY_COLUMNS,
    ["Plan", "2027-02", "20/1/70", "100"],
  ]);
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-02").received, 100);
  assert.equal(summary(ledger, "2027-03").total, 300);
  assert.equal(summary(ledger, "2027-04").total, 200);
});
