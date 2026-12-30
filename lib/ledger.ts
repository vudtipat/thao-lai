export type ItemType = "recurring" | "installment" | "oneoff";
export type Item = {
  id: string;
  name: string;
  type: ItemType;
  amount: number;
  startMonth: string;
  totalMonths: number;
  paidMonths: number;
  dueDay: number;
  note: string;
  sourceMonth?: string;
  sourceBalance?: number;
  lastPaymentDate?: string;
  firstBillingMonth?: string;
  sourceMonths?: string[];
  monthlyAmounts?: Record<string, number>;
  nextDueMonth?: string;
  sourcePaidMonths?: string[];
};
export type Ledger = {
  version: 1;
  items: Item[];
  payments: Record<string, string>;
  isDemo: boolean;
  source?: {
    format: "monthly-snapshot";
    month: string;
    clearedMonth?: string;
    warnings: string[];
    startingMonth?: string;
    hasPaymentHistory?: boolean;
  };
};
export const TYPE_LABELS: Record<ItemType, string> = {
  recurring: "รายจ่ายประจำ",
  installment: "รายการผ่อน",
  oneoff: "รายการเฉพาะเดือน",
};
export const SHEET_URL =
  "https://docs.google.com/spreadsheets/d/1pqXxvcNkRF4-ZRjx-wvP11MsGXVqS4ZgKOjWD8rfb9M/edit?gid=956712170#gid=956712170";
export const COLUMNS = [
  "id",
  "name",
  "type",
  "amount",
  "startMonth",
  "totalMonths",
  "paidMonths",
  "dueDay",
  "note",
  "paidFor",
];
export function validMonth(value: string) {
  return (
    /^\d{4}-(0[1-9]|1[0-2])$/.test(value) &&
    Number(value.slice(0, 4)) >= 1900 &&
    Number(value.slice(0, 4)) <= 2200
  );
}
export function currentMonth() {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}
export function monthDiff(start: string, end: string) {
  return (
    (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
    Number(end.slice(5)) -
    Number(start.slice(5))
  );
}
export function shiftMonth(month: string, offset: number) {
  const date = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + offset, 1),
  );
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function monthLabel(month: string, short = false) {
  return new Intl.DateTimeFormat("th-TH", {
    month: short ? "short" : "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}
export const money = (amount: number) =>
  new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
export const paymentKey = (id: string, month: string) => `${id}:${month}`;
export function isDue(item: Item, month: string) {
  if (item.sourceMonth && item.type === "oneoff")
    return month === (item.firstBillingMonth ?? item.startMonth);
  if (item.sourceMonth && month > item.sourceMonth) {
    if (month < (item.firstBillingMonth ?? item.sourceMonth)) return false;
    if (item.type === "recurring") return true;
    if (item.sourcePaidMonths?.includes(month)) return true;
    const offset = forecastInstallmentOffset(item, month);
    return offset >= 0 && offset < item.totalMonths - item.paidMonths;
  }
  if (item.sourceMonth && item.sourceMonths)
    return item.sourceMonths.includes(month);
  if (item.sourceMonth)
    return (
      Boolean(item.sourceMonths?.includes(month)) ||
      (month === item.sourceMonth &&
        (!item.firstBillingMonth || month >= item.firstBillingMonth) &&
        (item.type !== "installment" || item.paidMonths < item.totalMonths)) ||
      month === item.lastPaymentDate?.slice(0, 7)
    );
  const offset = monthDiff(item.startMonth, month);
  if (offset < 0) return false;
  if (item.type === "oneoff") return offset === 0;
  if (item.type === "installment")
    return offset < item.totalMonths - item.paidMonths;
  return true;
}
function forecastInstallmentOffset(item: Item, month: string) {
  const next = item.nextDueMonth ?? item.sourceMonth ?? item.startMonth;
  return (
    monthDiff(next, month) -
    (item.sourcePaidMonths ?? []).filter((paid) => paid >= next && paid < month)
      .length
  );
}
export function installmentNumber(item: Item, month: string) {
  const offset = item.sourceMonth
    ? forecastInstallmentOffset(item, month)
    : monthDiff(item.startMonth, month);
  return Math.max(1, Math.min(item.totalMonths, item.paidMonths + offset + 1));
}
export function sum(items: Item[]) {
  return (
    items.reduce((total, item) => total + Math.round(item.amount * 100), 0) /
    100
  );
}
export function summary(ledger: Ledger, month: string) {
  const items = ledger.items
    .filter((item) => isDue(item, month))
    .map((item) =>
      item.monthlyAmounts?.[month] !== undefined
        ? { ...item, amount: item.monthlyAmounts[month] }
        : item,
    );
  const paid = items.filter((item) =>
    Boolean(ledger.payments[paymentKey(item.id, month)]),
  );
  const total = sum(items);
  const received = sum(paid);
  return {
    items,
    paid,
    total,
    received,
    remaining: Math.round((total - received) * 100) / 100,
  };
}
export function installmentPaid(
  item: Item,
  payments: Ledger["payments"],
  until?: string,
) {
  if (item.sourceMonth) return item.paidMonths;
  let paid = item.paidMonths;
  for (let i = 0; i < item.totalMonths - item.paidMonths; i++) {
    const month = shiftMonth(item.startMonth, i);
    if ((!until || month <= until) && payments[paymentKey(item.id, month)])
      paid++;
  }
  return paid;
}
export function validateItem(value: unknown): Item {
  if (!value || typeof value !== "object")
    throw new Error("รูปแบบรายการไม่ถูกต้อง");
  const item = value as Item;
  if (item.nextDueMonth !== undefined && !validMonth(item.nextDueMonth))
    throw new Error("เดือนงวดถัดไปไม่ถูกต้อง");
  if (
    item.sourcePaidMonths !== undefined &&
    (!Array.isArray(item.sourcePaidMonths) ||
      !item.sourcePaidMonths.every(validMonth))
  )
    throw new Error("เดือนที่รับเงินในชีตไม่ถูกต้อง");
  if (
    item.sourceMonths !== undefined &&
    (!Array.isArray(item.sourceMonths) ||
      item.sourceMonths.length > 1200 ||
      !item.sourceMonths.every(validMonth))
  )
    throw new Error("ประวัติเดือนในชีตไม่ถูกต้อง");
  if (
    item.monthlyAmounts !== undefined &&
    (!item.monthlyAmounts ||
      typeof item.monthlyAmounts !== "object" ||
      Object.entries(item.monthlyAmounts).some(
        ([month, amount]) =>
          !validMonth(month) ||
          typeof amount !== "number" ||
          !Number.isFinite(amount) ||
          amount <= 0,
      ))
  )
    throw new Error("ยอดรายเดือนในประวัติไม่ถูกต้อง");
  if (item.sourceMonth !== undefined && !validMonth(item.sourceMonth))
    throw new Error("เดือนอ้างอิงในชีตไม่ถูกต้อง");
  if (
    item.firstBillingMonth !== undefined &&
    !validMonth(item.firstBillingMonth)
  )
    throw new Error("เดือนเริ่มคิดในชีตไม่ถูกต้อง");
  if (
    item.sourceBalance !== undefined &&
    (typeof item.sourceBalance !== "number" ||
      !Number.isFinite(item.sourceBalance) ||
      item.sourceBalance < 0)
  )
    throw new Error("ยอดคงเหลือในชีตไม่ถูกต้อง");
  if (
    item.lastPaymentDate !== undefined &&
    (typeof item.lastPaymentDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.lastPaymentDate) ||
      !Number.isFinite(Date.parse(`${item.lastPaymentDate}T00:00:00Z`)) ||
      new Date(`${item.lastPaymentDate}T00:00:00Z`)
        .toISOString()
        .slice(0, 10) !== item.lastPaymentDate)
  )
    throw new Error("วันที่รับเงินล่าสุดไม่ถูกต้อง");
  if (typeof item.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(item.id))
    throw new Error("id ต้องเป็นตัวอักษรอังกฤษ ตัวเลข ขีดกลาง หรือขีดล่าง และไม่ซ้ำกัน");
  if (
    typeof item.name !== "string" ||
    !item.name.trim() ||
    item.name.length > 150
  )
    throw new Error("กรุณาระบุชื่อรายการไม่เกิน 150 ตัวอักษร");
  if (!["recurring", "installment", "oneoff"].includes(item.type))
    throw new Error("type ต้องเป็น recurring, installment หรือ oneoff");
  if (
    typeof item.amount !== "number" ||
    !Number.isFinite(item.amount) ||
    item.amount <= 0 ||
    item.amount > 100_000_000 ||
    Math.abs(item.amount * 100 - Math.round(item.amount * 100)) > 0.00001
  )
    throw new Error("จำนวนเงินต้องมากกว่า 0 และมีทศนิยมไม่เกิน 2 ตำแหน่ง");
  if (typeof item.startMonth !== "string" || !validMonth(item.startMonth))
    throw new Error("เดือนต้องเป็นรูปแบบ ค.ศ. YYYY-MM เช่น 2026-12");
  if (!Number.isInteger(item.dueDay) || item.dueDay < 1 || item.dueDay > 31)
    throw new Error("วันครบกำหนดต้องอยู่ระหว่าง 1–31");
  if (
    !Number.isInteger(item.paidMonths) ||
    item.paidMonths < 0 ||
    !Number.isInteger(item.totalMonths) ||
    item.totalMonths < 0
  )
    throw new Error("จำนวนงวดต้องเป็นจำนวนเต็มที่ไม่ติดลบ");
  if (
    item.type === "installment" &&
    (item.totalMonths < 1 ||
      item.totalMonths > 1200 ||
      item.paidMonths > item.totalMonths)
  )
    throw new Error(
      "จำนวนงวดต้องอยู่ระหว่าง 1–1,200 และงวดที่จ่ายแล้วต้องไม่เกินงวดทั้งหมด",
    );
  if (typeof item.note !== "string" || item.note.length > 1000)
    throw new Error("หมายเหตุต้องไม่เกิน 1,000 ตัวอักษร");
  return { ...item, name: item.name.trim() };
}
export function validateLedger(value: unknown): Ledger {
  if (!value || typeof value !== "object") throw new Error("รูปแบบไฟล์ไม่ถูกต้อง");
  const data = value as Ledger;
  if (
    data.version !== 1 ||
    !Array.isArray(data.items) ||
    !data.payments ||
    typeof data.payments !== "object" ||
    Array.isArray(data.payments) ||
    typeof data.isDemo !== "boolean"
  )
    throw new Error("ไฟล์นี้ไม่ใช่ข้อมูลสำรองของเท่าไหร่");
  const items = data.items.map(validateItem);
  if (new Set(items.map((i) => i.id)).size !== items.length)
    throw new Error("พบ id ซ้ำกัน");
  const payments: Ledger["payments"] = {};
  for (const [key, date] of Object.entries(data.payments)) {
    if (typeof date !== "string" || !Number.isFinite(Date.parse(date)))
      throw new Error("วันที่รับเงินไม่ถูกต้อง");
    const split = key.lastIndexOf(":");
    const item = items.find((i) => i.id === key.slice(0, split));
    const month = key.slice(split + 1);
    if (item && validMonth(month) && isDue(item, month)) payments[key] = date;
  }
  if (
    data.source &&
    (data.source.format !== "monthly-snapshot" ||
      !validMonth(data.source.month) ||
      (data.source.clearedMonth !== undefined &&
        !validMonth(data.source.clearedMonth)) ||
      (data.source.startingMonth !== undefined &&
        !validMonth(data.source.startingMonth)) ||
      (data.source.hasPaymentHistory !== undefined &&
        typeof data.source.hasPaymentHistory !== "boolean") ||
      !Array.isArray(data.source.warnings) ||
      !data.source.warnings.every((w) => typeof w === "string"))
  )
    throw new Error("ข้อมูลอ้างอิงชีตไม่ถูกต้อง");
  return {
    version: 1,
    items,
    payments,
    isDemo: data.isDemo,
    ...(data.source ? { source: data.source } : {}),
  };
}
export function remainingBalance(item: Item, payments: Ledger["payments"]) {
  return (
    item.sourceBalance ??
    Math.round(
      (item.totalMonths - installmentPaid(item, payments)) * item.amount * 100,
    ) / 100
  );
}
function sheetNumber(value: unknown) {
  const text = String(value ?? "")
    .trim()
    .replace(/[฿,\s]/g, "");
  if (!text || !/^\d+(\.\d+)?$/.test(text))
    throw new Error("รูปแบบตัวเลขในชีตไม่ถูกต้อง");
  return Number(text);
}
function sheetDate(value: unknown): { month: string; day: number } | null {
  const match = String(value ?? "")
    .trim()
    .match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) {
    if (String(value ?? "").trim())
      throw new Error("วันที่รับเงินในชีตต้องเป็นวัน/เดือน/ปี");
    return null;
  }
  let year = Number(match[3]);
  if (year < 100) year += 2500;
  if (year > 2400) year -= 543;
  const month = `${year}-${match[2].padStart(2, "0")}`;
  const day = Number(match[1]);
  if (
    !validMonth(month) ||
    day < 1 ||
    day > new Date(Date.UTC(year, Number(match[2]), 0)).getUTCDate()
  )
    throw new Error("วันที่อ้างอิงในชีตไม่ถูกต้อง");
  return { month, day };
}
function monthlyRowType(row: unknown[]): ItemType {
  const explicit = String(row[8] ?? "").trim();
  const labels: Record<string, ItemType> = {
    recurring: "recurring",
    installment: "installment",
    oneoff: "oneoff",
    ประจำ: "recurring",
    รายเดือน: "recurring",
    ผ่อน: "installment",
    เฉพาะเดือน: "oneoff",
  };
  if (explicit) {
    if (!labels[explicit])
      throw new Error(
        "ประเภทในคอลัมน์ I ต้องเป็น recurring, installment หรือ oneoff",
      );
    return labels[explicit];
  }
  if (String(row[3] ?? "").trim()) return "installment";
  // The owner identified this existing credit-card row as a January-only bill.
  if (/บ[ั้]ตรเครดิต/.test(String(row[0] ?? ""))) return "oneoff";
  return "recurring";
}
export function parseMonthlySnapshot(
  rows: unknown[][],
  billingMonth?: string,
): Ledger {
  const header = rows.findIndex(
    (row) =>
      String(row[1] ?? "").trim() === "ยอดผ่อนรายเดือน" &&
      String(row[2] ?? "").trim() === "ผ่อนแล้ว" &&
      String(row[3] ?? "").trim() === "จำนวนทั้งหมด",
  );
  if (header < 0) throw new Error("ไม่พบหัวตารางรายเดือนที่รองรับ");
  const records: { row: unknown[]; index: number }[] = [];
  for (let i = header + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.every((cell) => String(cell ?? "").trim() === "")) break;
    if (String(row[0] ?? "").trim()) records.push({ row, index: i });
  }
  const months = [
    ...new Set(
      records
        .map(({ row }) => sheetDate(row[4])?.month)
        .filter((m): m is string => Boolean(m)),
    ),
  ];
  if (!months.length)
    throw new Error("ชีตต้องมีวันที่รับเงินอย่างน้อยหนึ่งรายการเพื่อระบุเดือนของข้อมูล");
  if (billingMonth !== undefined && !validMonth(billingMonth))
    throw new Error("เดือนเรียกเก็บต้องเป็นรูปแบบ YYYY-MM");
  // This is a fixed starting period, not a month that needs updating on deploy.
  // Each active row must have a receipt for a period before that period closes.
  const startingMonth = billingMonth ?? shiftMonth(months.sort()[0], 1);
  const activeRows = records.filter(({ row }) => {
    const type = monthlyRowType(row);
    if (type === "installment")
      return sheetNumber(row[2] || 0) < sheetNumber(row[3]);
    if (type === "oneoff") {
      const firstMonth = String(row[7] ?? "").trim() || startingMonth;
      const received = sheetDate(row[4]);
      return !received || received.month < firstMonth;
    }
    return true;
  });
  const openMonths = activeRows.map(({ row, index }) => {
    const firstMonth = String(row[7] ?? "").trim();
    if (firstMonth && !validMonth(firstMonth))
      throw new Error(`แถว ${index + 1}: เดือนเริ่มคิดในคอลัมน์ H ต้องเป็น YYYY-MM`);
    const paidDate = sheetDate(row[4]);
    if (paidDate) {
      const nextMonth = shiftMonth(paidDate.month, 1);
      return firstMonth && firstMonth > nextMonth ? firstMonth : nextMonth;
    }
    // An undated original row stays unpaid in the starting period. New rows
    // should specify their first period in H so they are not treated as old debt.
    return firstMonth || startingMonth;
  });
  const firstOpenMonth =
    openMonths.sort()[0] ?? shiftMonth(months.sort().at(-1)!, 1);
  const month = firstOpenMonth > startingMonth ? firstOpenMonth : startingMonth;
  const clearedMonth = shiftMonth(month, -1);
  const warnings: string[] = [];
  const payments: Ledger["payments"] = {};
  const items = records.map(({ row, index }) => {
    try {
      const date = sheetDate(row[4]);
      const firstBillingMonth = String(row[7] ?? "").trim() || startingMonth;
      const type = monthlyRowType(row);
      const id = `sheet-row-${index + 1}`;
      const lastPaymentDate = date
        ? `${date.month}-${String(date.day).padStart(2, "0")}`
        : undefined;
      if (date)
        payments[paymentKey(id, date.month)] =
          `${lastPaymentDate}T00:00:00.000Z`;
      const hasTotal = String(row[3] ?? "").trim() !== "";
      const hasPaid = String(row[2] ?? "").trim() !== "";
      if (hasPaid && !hasTotal)
        throw new Error("มีจำนวนงวดที่จ่ายแล้ว แต่ไม่ได้ระบุจำนวนงวดทั้งหมด");
      const amount = sheetNumber(row[1]);
      const totalMonths = hasTotal ? sheetNumber(row[3]) : 0;
      const paidMonths = hasPaid ? sheetNumber(row[2]) : 0;
      const sourceBalance = String(row[5] ?? "").trim()
        ? sheetNumber(row[5])
        : undefined;
      if (
        sourceBalance !== undefined &&
        hasTotal &&
        Math.abs(
          sourceBalance -
            Math.round((totalMonths - paidMonths) * amount * 100) / 100,
        ) > 0.01
      )
        warnings.push(
          `แถว ${index + 1}: ใช้ยอดคงเหลือตามชีต ซึ่งต่างจากค่างวดคูณงวดที่เหลือ`,
        );
      return validateItem({
        id,
        name: String(row[0]).trim(),
        type,
        amount,
        startMonth: type === "oneoff" ? firstBillingMonth : month,
        totalMonths,
        paidMonths,
        dueDay: 1,
        note: [
          String(row[6] ?? "").trim(),
          type === "oneoff"
            ? "รายการเฉพาะเดือน"
            : !hasTotal
              ? "ชีตไม่ระบุจำนวนงวด"
              : "จำนวนงวดที่จ่ายแล้วตามชีต",
          date
            ? `รับล่าสุด ${date.day}/${Number(date.month.slice(5))}/${Number(date.month.slice(0, 4)) + 543}`
            : "ยังไม่มีวันที่รับเงิน",
        ]
          .filter(Boolean)
          .join(" · "),
        sourceMonth: month,
        nextDueMonth: [
          month,
          firstBillingMonth,
          ...(date ? [shiftMonth(date.month, 1)] : []),
        ]
          .sort()
          .at(-1),
        sourcePaidMonths: date ? [date.month] : [],
        firstBillingMonth,
        ...(lastPaymentDate ? { lastPaymentDate } : {}),
        ...(sourceBalance !== undefined ? { sourceBalance } : {}),
      });
    } catch (error) {
      throw new Error(
        `แถว ${index + 1}: ${error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง"}`,
      );
    }
  });
  if (!items.length) throw new Error("ชีตไม่มีรายการในตารางรายเดือน");
  const declared = rows[header][4];
  if (
    String(declared ?? "").trim() &&
    Math.abs(sheetNumber(declared) - sum(items)) > 0.01
  )
    throw new Error("ชีตมียอดรวมไม่ตรงกับผลรวมรายการ กรุณาตรวจสอบก่อนแสดงยอด");
  return {
    version: 1,
    items,
    payments,
    isDemo: false,
    source: {
      format: "monthly-snapshot",
      month,
      clearedMonth,
      warnings,
      startingMonth,
    },
  };
}
export const HISTORY_COLUMNS = ["รายการ", "เดือน", "วันที่รับเงิน", "จำนวนเงิน"];

export function applyPaymentHistory(ledger: Ledger, rows: unknown[][]): Ledger {
  if (!ledger.source) throw new Error("ประวัติรับเงินใช้กับตารางรายเดือนภาษาไทย");
  if (
    !rows.length ||
    HISTORY_COLUMNS.some(
      (name) =>
        !rows[0]
          .map(String)
          .map((s) => s.trim())
          .includes(name),
    )
  )
    throw new Error("ประวัติรับเงิน: ต้องมีคอลัมน์ รายการ, เดือน, วันที่รับเงิน, จำนวนเงิน");
  const headers = rows[0].map((cell) => String(cell).trim());
  const items = ledger.items.map((item) => ({
    ...item,
    monthlyAmounts: { ...item.monthlyAmounts },
  }));
  const payments = { ...ledger.payments };
  const recorded = new Set<string>();
  const knownMonths = new Set<string>();
  rows.slice(1).forEach((row, index) => {
    if (row.every((cell) => String(cell ?? "").trim() === "")) return;
    const get = (name: string) =>
      String(row[headers.indexOf(name)] ?? "").trim();
    try {
      const month = get("เดือน");
      if (!validMonth(month)) throw new Error("เดือนต้องเป็นปี ค.ศ. YYYY-MM");
      const normalizeName = (name: string) =>
        name.trim().replace(/บ้ตรเครดิต/g, "บัตรเครดิต");
      const matches = items.filter(
        (item) =>
          (item.id === get("รายการ") ||
            normalizeName(item.name) === normalizeName(get("รายการ"))) &&
          (item.type !== "oneoff" ||
            (item.firstBillingMonth ?? item.startMonth) === month),
      );
      if (matches.length !== 1)
        throw new Error(
          "ไม่พบรายการที่ตรงกันเพียงรายการเดียว กรุณาใช้ชื่อตามชีตหรือ id ของรายการ",
        );
      const item = matches[0];
      const date = sheetDate(get("วันที่รับเงิน"));
      if (!date) throw new Error("กรุณาระบุวันที่รับเงินจริง");
      const amount = sheetNumber(get("จำนวนเงิน"));
      if (
        amount <= 0 ||
        Math.abs(amount * 100 - Math.round(amount * 100)) > 0.00001
      )
        throw new Error("จำนวนเงินต้องมากกว่า 0 ทศนิยมไม่เกิน 2 ตำแหน่ง");
      const key = paymentKey(item.id, month);
      if (recorded.has(key))
        throw new Error(
          "รายการนี้มีประวัติในเดือนเดียวกันแล้ว ให้รวมเป็นหนึ่งแถวต่อรายการต่อเดือน",
        );
      recorded.add(key);
      const paidAt = `${date.month}-${String(date.day).padStart(2, "0")}T00:00:00.000Z`;
      const receiptMonthKey = paymentKey(item.id, date.month);
      if (
        receiptMonthKey !== key &&
        payments[receiptMonthKey] === paidAt &&
        !recorded.has(receiptMonthKey)
      )
        delete payments[receiptMonthKey];
      payments[key] = paidAt;
      item.monthlyAmounts[month] = amount;
      knownMonths.add(month);
    } catch (error) {
      throw new Error(
        `ประวัติรับเงิน แถว ${index + 2}: ${error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง"}`,
      );
    }
  });
  const start =
    ledger.source.startingMonth ??
    items.map((item) => item.firstBillingMonth ?? item.startMonth).sort()[0];
  const candidates = items.flatMap((item) => {
    const first = item.firstBillingMonth ?? start;
    if (item.type === "oneoff")
      return payments[paymentKey(item.id, first)] ? [] : [first];
    if (item.type === "installment" && item.paidMonths >= item.totalMonths)
      return [];
    for (let i = 0; i < 1200; i++) {
      const month = shiftMonth(first < start ? start : first, i);
      if (!payments[paymentKey(item.id, month)]) {
        item.nextDueMonth = month;
        return [month];
      }
    }
    throw new Error("ประวัติรับเงินเกินช่วงที่รองรับ");
  });
  const latestRecorded =
    [...knownMonths, ...Object.keys(payments).map((key) => key.slice(-7))]
      .sort()
      .at(-1) ?? start;
  const next = candidates.sort()[0] ?? shiftMonth(latestRecorded, 1);
  const month = next < start ? start : next;
  const through = month > latestRecorded ? month : latestRecorded;
  const months: string[] = [];
  for (
    let m = start;
    m <= through && months.length < 1200;
    m = shiftMonth(m, 1)
  )
    months.push(m);
  for (const item of items) {
    item.sourceMonth = month;
    item.sourcePaidMonths = Object.keys(payments)
      .filter((key) => key.startsWith(`${item.id}:`))
      .map((key) => key.slice(-7));
    item.sourceMonths = [
      ...new Set([
        ...months.filter(
          (m) =>
            m >= (item.firstBillingMonth ?? start) &&
            (item.type !== "installment" ||
              item.paidMonths < item.totalMonths ||
              Boolean(payments[paymentKey(item.id, m)])),
        ),
        ...Object.keys(item.monthlyAmounts),
        ...Object.keys(payments)
          .filter((key) => key.startsWith(`${item.id}:`))
          .map((key) => key.slice(-7)),
      ]),
    ];
  }
  return validateLedger({
    ...ledger,
    items,
    payments,
    source: {
      ...ledger.source,
      month,
      clearedMonth: shiftMonth(month, -1),
      hasPaymentHistory: true,
    },
  });
}
export function parseSheetRows(
  rows: unknown[][],
  billingMonth?: string,
): Ledger {
  if (!rows.length) throw new Error("ชีตไม่มีข้อมูล กรุณาเพิ่มแถวหัวคอลัมน์");
  if (rows.some((row) => String(row[1] ?? "").trim() === "ยอดผ่อนรายเดือน"))
    return parseMonthlySnapshot(rows, billingMonth);
  const headers = rows[0].map((cell) =>
    String(cell)
      .trim()
      .replace(/^\uFEFF/, ""),
  );
  for (const header of ["id", "name", "type", "amount", "startMonth"]) {
    if (!headers.includes(header))
      throw new Error(`ไม่พบคอลัมน์ ${header} กรุณาใช้รูปแบบตามไฟล์ตัวอย่าง`);
  }
  const items: Item[] = [];
  const payments: Ledger["payments"] = {};
  rows.slice(1).forEach((row, index) => {
    if (row.every((cell) => String(cell ?? "").trim() === "")) return;
    const get = (key: string) => String(row[headers.indexOf(key)] ?? "").trim();
    try {
      const item = validateItem({
        id: get("id"),
        name: get("name"),
        type: get("type"),
        amount: sheetNumber(get("amount")),
        startMonth: get("startMonth"),
        totalMonths: Number(get("totalMonths") || 0),
        paidMonths: Number(get("paidMonths") || 0),
        dueDay: Number(get("dueDay") || 1),
        note: get("note"),
      });
      if (items.some((other) => other.id === item.id))
        throw new Error("id ซ้ำกับรายการก่อนหน้า");
      const months = get("paidFor")
        .split(/[;,]/)
        .map((m) => m.trim())
        .filter(Boolean);
      for (const month of months) {
        if (!validMonth(month) || !isDue(item, month))
          throw new Error(`paidFor มีเดือนที่ไม่อยู่ในกำหนดชำระ: ${month}`);
        payments[paymentKey(item.id, month)] = `${month}-01T00:00:00.000Z`;
      }
      items.push(item);
    } catch (error) {
      throw new Error(
        `แถว ${index + 2}: ${error instanceof Error ? error.message : "ข้อมูลไม่ถูกต้อง"}`,
      );
    }
  });
  return { version: 1, items, payments, isDemo: false };
}
export function makeDemo(month: string): Ledger {
  const start = shiftMonth(month, -5);
  const raw: Item[] = [
    {
      id: "food",
      name: "ค่าอาหาร",
      type: "recurring",
      amount: 3000,
      startMonth: start,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 5,
      note: "มื้ออร่อยของทุกวัน",
    },
    {
      id: "internet",
      name: "ค่าอินเทอร์เน็ต",
      type: "recurring",
      amount: 600,
      startMonth: start,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 5,
      note: "เน็ตบ้าน หารกันคนละครึ่ง",
    },
    {
      id: "phone",
      name: "ค่าโทรศัพท์",
      type: "recurring",
      amount: 300,
      startMonth: start,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 10,
      note: "แพ็กเกจรายเดือน",
    },
    {
      id: "streaming",
      name: "ค่าสตรีมมิง",
      type: "recurring",
      amount: 300,
      startMonth: start,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 10,
      note: "Netflix และ Spotify",
    },
    {
      id: "car",
      name: "ผ่อนรถยนต์",
      type: "installment",
      amount: 8500,
      startMonth: start,
      totalMonths: 60,
      paidMonths: 18,
      dueDay: 15,
      note: "รถคันโปรดของพี่",
    },
    {
      id: "home",
      name: "ผ่อนบ้าน",
      type: "installment",
      amount: 4000,
      startMonth: start,
      totalMonths: 120,
      paidMonths: 30,
      dueDay: 15,
      note: "บ้านของเรา",
    },
    {
      id: "credit",
      name: "ผ่อนบัตรเครดิต",
      type: "installment",
      amount: 750,
      startMonth: start,
      totalMonths: 10,
      paidMonths: 2,
      dueDay: 20,
      note: "เครื่องซักผ้า · ดอกเบี้ย 0%",
    },
    {
      id: "groceries",
      name: "ของใช้เข้าบ้าน",
      type: "oneoff",
      amount: 680,
      startMonth: month,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 25,
      note: "ฝากซื้อจากซูเปอร์มาร์เก็ต",
    },
    {
      id: "delivery",
      name: "ค่าอาหารที่ฝากสั่ง",
      type: "oneoff",
      amount: 320,
      startMonth: month,
      totalMonths: 0,
      paidMonths: 0,
      dueDay: 25,
      note: "มื้อเย็นวันเสาร์ที่ผ่านมา",
    },
  ];
  const payments: Ledger["payments"] = {};
  for (let i = -5; i < 0; i++) {
    const m = shiftMonth(month, i);
    raw
      .filter((item) => isDue(item, m))
      .forEach((item) => {
        payments[paymentKey(item.id, m)] = `${m}-05T12:00:00Z`;
      });
  }
  for (const id of ["food", "internet"])
    payments[paymentKey(id, month)] = `${month}-05T12:00:00Z`;
  return { version: 1, items: raw, payments, isDemo: true };
}
