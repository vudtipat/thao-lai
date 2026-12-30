import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseSheetRows,
  summary,
  installmentPaid,
  remainingBalance,
  validateLedger,
} from "../lib/ledger.ts";

// Synthetic values: the real sheet and credentials are never saved as fixtures.
function rows() {
  return [
    ["", "ยอดผ่อนรายเดือน", "ผ่อนแล้ว", "จำนวนทั้งหมด", "฿350.01", "฿1,400.07"],
    ["Account A", "฿100.01", "10", "24", "20/12/69", "฿1,400.07", "Appliance"],
    ["Account B", "200", "", "", "20/12/69"],
    ["New purchase", "50"],
    [],
    ["", "", "", "", "", "", "", "", "฿350.01"],
  ];
}
test("Thai sheet opens next January and keeps the new credit purchase out of December", () => {
  const ledger = parseSheetRows(rows());
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(ledger.source.clearedMonth, "2026-12");
  const january = summary(ledger, "2027-01");
  assert.equal(january.total, 350.01);
  assert.equal(january.received, 0);
  assert.equal(january.remaining, 350.01);
  const december = summary(ledger, "2026-12");
  assert.equal(december.items.length, 2);
  assert.equal(december.received, 300.01);
  assert.equal(december.remaining, 0);
});
test("paid installment count includes the dated receipt and is not counted twice", () => {
  const ledger = parseSheetRows(rows());
  const item = ledger.items[0];
  assert.equal(installmentPaid(item, ledger.payments, "2026-12"), 10);
  assert.equal(installmentPaid(item, ledger.payments, "2027-01"), 10);
  assert.equal(item.lastPaymentDate, "2026-12-20");
});
test("source balance is authoritative when rounded monthly payments differ", () => {
  const ledger = parseSheetRows(rows());
  assert.equal(remainingBalance(ledger.items[0], ledger.payments), 1400.07);
  assert.equal(ledger.source.warnings.length, 1);
});
test("blank term counts stay unknown and do not become made-up installment plans", () => {
  const ledger = parseSheetRows(rows());
  assert.equal(ledger.items[1].type, "recurring");
  assert.equal(ledger.items[1].totalMonths, 0);
  assert.equal(ledger.items.length, 3);
  assert.equal(summary(ledger, "2027-02").items.length, 3);
});
test("the starting period prevents a partial January receipt from advancing the whole app", () => {
  const input = rows();
  input[1][4] = "20/1/70";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-01").received, 100.01);
  assert.equal(summary(ledger, "2027-01").remaining, 250);
});
test("complete installment plans do not generate another obligation", () => {
  const input = rows();
  input[1][2] = "24";
  input[1][5] = "0";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(summary(ledger, "2027-01").total, 250);
  assert.equal(summary(ledger, "2026-12").total, 300.01);
});
test("unreliable totals and malformed dates fail instead of producing a misleading total", () => {
  const mismatch = rows();
  mismatch[0][4] = "900";
  assert.throws(() => parseSheetRows(mismatch), /ยอดรวมไม่ตรง/);
  const badDate = rows();
  badDate[1][4] = "31/2/69";
  assert.throws(() => parseSheetRows(badDate), /วันที่/);
  const noDate = rows();
  noDate[1][4] = "";
  noDate[2][4] = "";
  assert.throws(() => parseSheetRows(noDate), /วันที่รับเงิน/);
});
test("a snapshot backup preserves its billing period, exact balances and logged receipts", () => {
  const ledger = parseSheetRows(rows(), "2027-01");
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger))), ledger);
});

test("the unpaid credit row holds January even when every dated row has a January receipt", () => {
  const input = rows();
  input[1][4] = "20/1/70";
  input[2][4] = "20/1/70";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-01").remaining, 50);
});
test("all January receipts open February, and all February receipts open March without changing configuration", () => {
  const input = rows();
  for (const row of input.slice(1, 4)) row[4] = "20/1/70";
  let ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-01").remaining, 0);
  assert.equal(summary(ledger, "2027-02").received, 0);
  assert.equal(summary(ledger, "2027-02").total, 350.01);
  for (const row of input.slice(1, 4)) row[4] = "20/2/70";
  ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-03");
});
test("one February receipt cannot close the period while another January obligation is still unpaid", () => {
  const input = rows();
  input[1][4] = "20/2/70";
  input[2][4] = "20/1/70";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-01");
});
test("new purchases specify their first month without reopening old periods or billing future purchases early", () => {
  const input = rows();
  input[1][4] = "20/1/70";
  input[2][4] = "20/1/70";
  input[3][7] = "2027-02";
  let ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-01").items.length, 2);
  assert.equal(summary(ledger, "2027-02").remaining, 350.01);
  input[3][7] = "2027-03";
  ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-02").total, 300.01);
});
test("completed installment plans never prevent active monthly rows opening the next period", () => {
  const input = rows();
  input[1][2] = "24";
  input[1][5] = "0";
  input[2][4] = "20/1/70";
  input[3][4] = "20/1/70";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-02").total, 250);
});

test("the existing credit-card label and its spelling variant are one-off bills", () => {
  for (const name of ["บัตรเครดิต", "บ้ตรเครดิต"]) {
    const input = rows();
    input[3][0] = name;
    const ledger = parseSheetRows(input, "2027-01");
    assert.equal(ledger.items[2].type, "oneoff");
    assert.equal(summary(ledger, "2027-01").total, 350.01);
    assert.equal(summary(ledger, "2026-12").items.length, 2);
  }
});
test("a settled January-only credit bill disappears in February and never blocks March", () => {
  const input = rows();
  input[3][0] = "บัตรเครดิต";
  for (const row of input.slice(1, 4)) row[4] = "20/1/70";
  let ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-02").total, 300.01);
  assert.equal(summary(ledger, "2027-01").remaining, 0);
  input[1][4] = "20/2/70";
  input[2][4] = "20/2/70";
  ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-03");
  assert.equal(summary(ledger, "2027-03").total, 300.01);
});
test("an unpaid January-only bill still holds January until its actual receipt is logged", () => {
  const input = rows();
  input[3][0] = "บัตรเครดิต";
  input[1][4] = "20/1/70";
  input[2][4] = "20/1/70";
  const ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-01").remaining, 50);
});
test("new one-off bills can specify their type and month without relying on their name", () => {
  const input = rows();
  input[3][7] = "2027-02";
  input[3][8] = "oneoff";
  input[1][4] = "20/1/70";
  input[2][4] = "20/1/70";
  let ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-01").total, 300.01);
  for (const row of input.slice(1, 4)) row[4] = "20/2/70";
  ledger = parseSheetRows(input, "2027-01");
  assert.equal(ledger.source.month, "2027-03");
  assert.equal(summary(ledger, "2027-03").total, 300.01);
});
