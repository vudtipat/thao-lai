import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPaymentHistory,
  HISTORY_COLUMNS,
  parseSheetRows,
  summary,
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
const fullJanuary = [
  ["Plan", "2027-01", "20/1/70", "100"],
  ["Monthly", "2027-01", "20/1/70", "200"],
  ["Extra", "2027-01", "20/1/70", "50"],
];
const load = (logs, rows = source()) =>
  applyPaymentHistory(parseSheetRows(rows, "2027-01"), [
    HISTORY_COLUMNS,
    ...logs,
  ]);

test("full January receipts open February without repeating January-only expenses", () => {
  const ledger = load(fullJanuary);
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(ledger.source.hasPaymentHistory, true);
  assert.equal(summary(ledger, "2027-01").total, 350);
  assert.equal(summary(ledger, "2027-01").received, 350);
  assert.equal(summary(ledger, "2027-02").total, 300);
  assert.equal(summary(ledger, "2027-02").received, 0);
});
test("partial receipts keep the period open and preserve every unpaid obligation", () => {
  const ledger = load([fullJanuary[1]]);
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-01").remaining, 150);
});
test("a late February receipt settles January and cannot also mark February paid", () => {
  const rows = source();
  rows[1][4] = "20/2/70";
  const logs = fullJanuary.map((row) => [...row]);
  logs[0][2] = "20/2/70";
  const ledger = load(logs, rows);
  assert.equal(ledger.source.month, "2027-02");
  assert.equal(summary(ledger, "2027-01").remaining, 0);
  assert.equal(summary(ledger, "2027-02").received, 0);
});
test("historical amounts remain exact after monthly amounts change in the source", () => {
  const rows = source();
  rows[0][4] = "410";
  rows[1][1] = "120";
  rows[2][1] = "240";
  const ledger = load(fullJanuary, rows);
  assert.equal(summary(ledger, "2027-01").total, 350);
  assert.equal(summary(ledger, "2027-01").received, 350);
  assert.equal(summary(ledger, "2027-02").total, 360);
});
test("January stays open when February was paid first", () => {
  const ledger = load([
    ["Plan", "2027-02", "20/2/70", "100"],
    ["Monthly", "2027-02", "20/2/70", "200"],
    fullJanuary[2],
  ]);
  assert.equal(ledger.source.month, "2027-01");
  assert.equal(summary(ledger, "2027-01").remaining, 300);
  assert.equal(summary(ledger, "2027-02").received, 300);
});
test("duplicate receipts, unknown items, malformed months and invalid dates are rejected", () => {
  assert.throws(
    () => load([fullJanuary[0], fullJanuary[0]]),
    /ประวัติรับเงิน แถว 3/,
  );
  assert.throws(
    () => load([["Unknown", "2027-01", "20/1/70", "100"]]),
    /ไม่พบรายการ/,
  );
  assert.throws(() => load([["Plan", "2570-01", "20/1/70", "100"]]), /YYYY-MM/);
  assert.throws(() => load([["Plan", "2027-01", "31/2/70", "100"]]), /วันที่/);
});
test("multiple months and exact receipt amounts survive backup validation", () => {
  const ledger = load([
    ...fullJanuary,
    ["Plan", "2027-02", "20/2/70", "100"],
    ["Monthly", "2027-02", "20/2/70", "200"],
  ]);
  assert.equal(ledger.source.month, "2027-03");
  assert.equal(summary(ledger, "2027-01").received, 350);
  assert.equal(summary(ledger, "2027-02").received, 300);
  assert.deepEqual(validateLedger(JSON.parse(JSON.stringify(ledger))), ledger);
});
