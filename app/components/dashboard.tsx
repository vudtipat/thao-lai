"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  COLUMNS,
  currentMonth,
  installmentPaid,
  installmentNumber,
  isDue,
  money,
  monthDiff,
  monthLabel,
  paymentKey,
  SHEET_URL,
  shiftMonth,
  sum,
  summary,
  TYPE_LABELS,
  validateItem,
  validateLedger,
  type Item,
  type ItemType,
  type Ledger,
} from "@/lib/ledger";
import {
  getServerSnapshot,
  getSnapshot,
  getStorageError,
  getRawBackup,
  saveLedger,
  subscribe,
} from "@/lib/ledger-store";
import Icon, { type IconName } from "./icons";
import Link from "next/link";

type Filter = "all" | ItemType;
type SheetState = {
  status: "checking" | "unconfigured" | "connected" | "error";
  error?: string;
  syncedAt?: string;
  sheetName?: string;
  ledger?: Ledger;
};
const typeIcon: Record<ItemType, IconName> = {
  recurring: "repeat",
  installment: "pie",
  oneoff: "wallet",
};
function itemIcon(item: Item): IconName {
  if (/อาหาร/.test(item.name)) return "food";
  if (/เน็ต/.test(item.name)) return "wifi";
  if (/โทร/.test(item.name)) return "phone";
  if (/สตรีม|Netflix/.test(item.name)) return "play";
  if (/รถ/.test(item.name)) return "car";
  if (/บ้าน/.test(item.name) && item.type === "installment") return "home";
  return item.type === "installment"
    ? "card"
    : item.type === "oneoff"
      ? "bag"
      : "repeat";
}
function download(content: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const csvCell = (value: unknown) => `"${String(value).replace(/"/g, '""')}"`;
const noSubscribe = () => () => { };

export default function Dashboard() {
  const local = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const todayMonth = useSyncExternalStore(
    noSubscribe,
    currentMonth,
    () => "2026-12",
  );
  const [monthOverride, setMonthOverride] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [modal, setModal] = useState<
    "item" | "connect" | "share" | null
  >(null);
  const [editing, setEditing] = useState<Item | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    error?: boolean;
  } | null>(null);
  const [sheet, setSheet] = useState<SheetState>({ status: "checking" });
  const syncInFlight = useRef(false);
  const ledger = sheet.ledger ?? local;
  const snapshotSource = ledger.source;
  const month = monthOverride ?? snapshotSource?.month ?? todayMonth;
  const isForecast = month > (snapshotSource?.month ?? todayMonth);
  const remote = Boolean(sheet.ledger);
  const totals = summary(ledger, month);
  const groups = (["recurring", "installment", "oneoff"] as ItemType[]).map(
    (type) => ({
      type,
      items: totals.items.filter((item) => item.type === type),
      amount: sum(totals.items.filter((item) => item.type === type)),
    }),
  );
  const installments = ledger.items.filter(
    (item) => item.type === "installment",
  );
  const shownItems = totals.items.filter(
    (item) =>
      (filter === "all" || item.type === filter) &&
      `${item.name} ${item.note}`.toLowerCase().includes(query.toLowerCase()) &&
      (paymentFilter === "all" ||
        Boolean(ledger.payments[paymentKey(item.id, month)]) ===
        (paymentFilter === "paid")),
  );

  const notify = useCallback(
    (message: string, error = false) => setToast({ message, error }),
    [],
  );
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  const sync = useCallback(async () => {
    if (syncInFlight.current) return;
    syncInFlight.current = true;
    setSheet((prev) => prev.ledger ? prev : { status: "checking" });
    try {
      const response = await fetch("/api/sheets", {
        cache: "no-store",
        signal: AbortSignal.timeout(25_000),
      });
      const data = await response.json();
      if (!data.configured)
        setSheet((prev) =>
          prev.ledger
            ? {
              ...prev,
              status: "error",
              error: "การตั้งค่าเซิร์ฟเวอร์เปลี่ยนไป กำลังแสดงข้อมูลที่ซิงก์สำเร็จล่าสุด",
            }
            : { status: "unconfigured", error: data.error },
        );
      else if (!response.ok)
        throw new Error(data.error || "เชื่อมต่อ Google Sheet ไม่สำเร็จ");
      else
        setSheet({
          status: "connected",
          ledger: validateLedger(data.ledger),
          syncedAt: data.syncedAt,
          sheetName: data.sheetName,
        });
    } catch (error) {
      setSheet((prev) => ({
        ...prev,
        status: "error",
        error:
          error instanceof Error && error.name !== "TimeoutError"
            ? error.message
            : "การเชื่อมต่อหมดเวลา กรุณาลองอีกครั้ง",
      }));
    } finally {
      syncInFlight.current = false;
    }
  }, []);
  useEffect(() => {
    void sync();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") void sync();
    }, 60_000);
    const visible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [sync]);
  function commit(next: Ledger, message: string, replaceUnreadable = false) {
    try {
      saveLedger(next, replaceUnreadable);
      notify(message);
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ", true);
      return false;
    }
  }
  function togglePaid(item: Item) {
    if (remote) {
      notify(
        snapshotSource
          ? "สถานะรับเงินอ้างอิงวันที่ในคอลัมน์ E ของชีต แก้ไขที่ชีตแล้วแอปจะอัปเดตอัตโนมัติ"
          : "ข้อมูลมาจากชีต เพิ่มหรือลบเดือนในคอลัมน์ paidFor แล้วแอปจะอัปเดตอัตโนมัติ",
      );
      return;
    }
    const key = paymentKey(item.id, month);
    const payments = { ...local.payments };
    const paid = Boolean(payments[key]);
    if (paid) delete payments[key];
    else payments[key] = new Date().toISOString();
    commit(
      { ...local, payments },
      paid ? "ยกเลิกการรับเงินแล้ว" : `บันทึกรับเงิน ${item.name} แล้ว`,
    );
  }
  function openNew() {
    setEditing(null);
    setModal("item");
  }
  function shareText() {
    if (isForecast)
      return `[ยอดประมาณการ] ${monthLabel(month)}\n\n${totals.items.map((item) => `${item.name} ${money(item.amount)} บาท`).join("\n")}\n\nรวมประมาณ ${money(totals.total)} บาท\nอิงยอดล่าสุดและงวดที่เหลือ ไม่ถือว่าจ่ายแล้ว ยอดจริงอาจเปลี่ยนเมื่ออัปเดตชีต`;
    if (snapshotSource)
      return `สรุปยอดตามชีต เดือน${monthLabel(month)}\n\n${totals.items.map((item) => `${ledger.payments[paymentKey(item.id, month)] ? "✓ รับแล้ว" : "○ ยังไม่มีบันทึกรับ"} ${item.name} ${money(item.amount)} บาท${item.type === "installment" ? ` · ผ่อนแล้ว ${item.paidMonths}/${item.totalMonths} งวด` : ""}`).join("\n")}\n\nยอดรายเดือน ${money(totals.total)} บาท\nรับแล้ว ${money(totals.received)} บาท\nยอดที่ยังไม่มีบันทึกรับ ${money(totals.remaining)} บาท\nจากเท่าไหร่ ♡`;
    return `สรุปยอดเดือน${monthLabel(month)}\n\n${totals.items.map((item) => `${ledger.payments[paymentKey(item.id, month)] ? "✓" : "○"} ${item.name} ${money(item.amount)} บาท`).join("\n")}\n\nยอดรวม ${money(totals.total)} บาท\nรับแล้ว ${money(totals.received)} บาท\nคงเหลือต้องโอน ${money(totals.remaining)} บาท\n\nจากเท่าไหร่ ♡`;
  }
  async function share() {
    try {
      await navigator.clipboard.writeText(shareText());
      notify("คัดลอกสรุปแล้ว ส่งให้พี่สาวได้เลย ♡");
    } catch {
      setModal("share");
    }
  }
  function template() {
    download(
      "\uFEFF" + COLUMNS.map(csvCell).join(",") + "\r\n",
      "thao-rai-sheet-template.csv",
      "text/csv;charset=utf-8",
    );
    notify("ดาวน์โหลดหัวตารางแล้ว");
  }

  if (!sheet.ledger) {
    const loading = sheet.status === "checking";
    return (
      <div className="app-shell">
        <div className="workspace">
          <header className="topbar">
            <Link href="/" className="brand" aria-label="เท่าไหร่ หน้าหลัก">
              <span className="brand-mark">฿<span>?</span></span>
              <span>เท่าไหร่<span className="brand-tagline">เรื่องเงินของพี่กับเรา</span></span>
            </Link>
          </header>
          <main className="main-content">
            <section className="page-heading">
              <div>
                <h1>ภาพรวมรายเดือน<span className="heading-dot">.</span></h1>
                <p>เดือนนี้พี่ต้องโอนเท่าไหร่ ดูได้ในที่เดียว</p>
              </div>
            </section>
            <section className="panel data-state" aria-busy={loading}>
              <div role={loading ? "status" : "alert"}>
                <Icon
                  name={loading ? "refresh" : "info"}
                  size={32}
                  className={loading ? "spin" : undefined}
                />
                <h2>
                  {loading
                    ? "กำลังโหลดข้อมูล"
                    : sheet.status === "unconfigured"
                      ? "ยังไม่ได้เชื่อม Google Sheet"
                      : "โหลดข้อมูลไม่สำเร็จ"}
                </h2>
                <p>{loading ? "รอสักครู่ กำลังอ่านข้อมูลจากชีต" : sheet.error}</p>
              </div>
              {!loading && (
                <div className="data-state-actions">
                  <button className="button button-primary" onClick={() => void sync()}>
                    <Icon name="refresh" size={18} />ลองอีกครั้ง
                  </button>
                  <button className="button button-outline" onClick={() => setModal("connect")}>
                    รายละเอียดการเชื่อมต่อ
                  </button>
                </div>
              )}
            </section>
          </main>
        </div>
        {modal === "connect" && (
          <Modal title="เชื่อมต่อ Google Sheets" onClose={() => setModal(null)}>
            <Connection sheet={sheet} onSync={sync} onTemplate={template} />
          </Modal>
        )}
      </div>
    );
  }

  return (
    <div className="app-shell">
      <div className="workspace">
        <header className="topbar">
          <Link href="/" className="brand" aria-label="เท่าไหร่ หน้าหลัก">
            <span className="brand-mark">฿<span>?</span></span>
            <span>เท่าไหร่<span className="brand-tagline">เรื่องเงินของพี่กับเรา</span></span>
          </Link>
          <div className="topbar-right">
            <span className="data-tag">
              <span className="status-dot" />
              ข้อมูลจาก Google Sheets
            </span>
          </div>
        </header>
        <main className="main-content">
          <section className="page-heading">
            <div>
              <div className="eyebrow">
                OUR LITTLE MONEY SPACE <span>✧</span>
              </div>
              <h1>
                ภาพรวมรายเดือน
                <span className="heading-dot">.</span>
              </h1>
              <p>เดือนนี้พี่ต้องโอนเท่าไหร่ ดูได้ในที่เดียว</p>
            </div>
            <div className="heading-actions">
              <button
                className="button button-primary"
                onClick={
                  remote
                    ? () =>
                      window.open(
                        SHEET_URL,
                        "_blank",
                        "noopener,noreferrer",
                      )
                    : openNew
                }
              >
                <Icon name={remote ? "sheet" : "plus"} size={18} />
                {remote ? "แก้ไขใน Google Sheet" : "เพิ่มรายการ"}
              </button>
            </div>
          </section>

          {getStorageError() && (
            <div className="alert error">
              <Icon name="info" />
              {getStorageError()}
              <button
                onClick={() => {
                  try {
                    const raw = getRawBackup();
                    if (!raw) throw new Error("ไม่พบข้อมูลเดิมที่สามารถดาวน์โหลดได้");
                    download(raw, "thao-rai-recovery.json", "application/json");
                  } catch (error) {
                    notify(
                      error instanceof Error
                        ? error.message
                        : "อ่านข้อมูลเดิมไม่สำเร็จ",
                      true,
                    );
                  }
                }}
              >
                ดาวน์โหลดข้อมูลเดิม
              </button>
            </div>
          )}
          {sheet.status === "error" && (
            <div className="alert error">
              <Icon name="info" />
              <span>
                {sheet.error}
                {remote && " · กำลังแสดงข้อมูลที่ซิงก์ล่าสุด"}
              </span>
              <button onClick={() => void sync()}>ลองอีกครั้ง</button>
            </div>
          )}

          <div className="month-toolbar">
            <div className="month-picker">
              <button
                className="icon-button"
                aria-label="เดือนก่อนหน้า"
                onClick={() => setMonthOverride(shiftMonth(month, -1))}
              >
                <Icon name="chevron" size={17} className="rotate" />
              </button>
              <label className="month-control">
                <Icon name="calendar" size={18} />
                <span>{monthLabel(month)}</span>
                <Icon name="down" size={14} />
                <input
                  aria-label="เลือกเดือน"
                  type="month"
                  min="1900-01"
                  max="2200-12"
                  value={month}
                  onChange={(e) => {
                    if (e.target.value) setMonthOverride(e.target.value);
                  }}
                />
              </label>
              <button
                className="icon-button"
                aria-label="เดือนถัดไป"
                onClick={() => setMonthOverride(shiftMonth(month, 1))}
              >
                <Icon name="chevron" size={17} />
              </button>
            </div>
            {month === (snapshotSource?.month ?? todayMonth) ? (
              <span className="current-month">
                {snapshotSource ? "รอบปัจจุบัน" : "เดือนนี้"}
              </span>
            ) : (
              <button
                className="text-button"
                onClick={() => setMonthOverride(null)}
              >
                {snapshotSource ? "กลับรอบปัจจุบัน" : "กลับเดือนนี้"}
              </button>
            )}
          </div>
          {snapshotSource && (
            <div className="alert">
              <Icon name="sheet" />
              <span>
                รอบถัดไป {monthLabel(snapshotSource.month)} · รอบ
                {monthLabel(
                  snapshotSource.clearedMonth ??
                  shiftMonth(snapshotSource.month, -1),
                )}
                เคลียร์แล้ว · เลื่อนรอบเมื่อทุกรายการจ่ายครบ · รายการเฉพาะเดือนไม่คิดซ้ำ
                {month < snapshotSource.month &&
                  month !== snapshotSource.clearedMonth &&
                  " · ชีตไม่มีข้อมูลครบสำหรับเดือนที่เลือก"}
                {snapshotSource.warnings.length > 0 &&
                  " · ยอดผ่อนคงเหลือใช้ยอดที่ระบุในชีต"}
              </span>
              {month !== snapshotSource.month && (
                <button onClick={() => setMonthOverride(snapshotSource.month)}>
                  ดูรอบถัดไป
                </button>
              )}
            </div>
          )}
          {isForecast && (
            <div className="alert">
              <Icon name="calendar" />
              <span>
                ยอดประมาณการของ{monthLabel(month)} · ใช้ยอดรายเดือนล่าสุดและงวดที่เหลือ
                ไม่รวมรายการเฉพาะเดือนอื่น และไม่ถือว่าจ่ายแล้ว ยอดจริงอาจเปลี่ยนเมื่ออัปเดตชีต
              </span>
            </div>
          )}

          <>
            <div className="overview-top">
              <section className="balance-card">
                <div className="balance-topline">
                  <span>
                    <span className="tiny-dot" />
                    {isForecast
                      ? "ยอดประมาณการเดือนที่เลือก"
                      : snapshotSource
                        ? "ยอดที่พี่ต้องโอนรอบนี้"
                        : "ยอดที่พี่ต้องโอนเดือนนี้"}
                  </span>
                  <span className="balance-period">
                    {monthLabel(month, true)}
                  </span>
                </div>
                <div
                  className={`balance-amount ${money(totals.remaining).length > 11 ? "long-amount" : ""}`}
                >
                  <span>฿</span>
                  {money(totals.remaining)}
                  <span className="currency-label">บาท</span>
                </div>
                <p className="balance-caption">
                  {snapshotSource?.hasPaymentHistory
                    ? "เก็บข้อมูลจากแท็บประวัติรับเงิน แยกยอดและวันที่รับจริงตามรอบเดือน"
                    : snapshotSource
                      ? "สรุปจากยอดรายเดือน หักรายการที่มีวันที่รับเงินแล้ว"
                      : totals.remaining === 0 && totals.total > 0
                        ? "เคลียร์ครบแล้ว ขอบคุณนะพี่ ♡"
                        : "สรุปไว้ให้แล้ว โอนตามนี้ได้เลยนะพี่ ♡"}
                </p>
                <div className="balance-bottom">
                  <div>
                    <span className="balance-stat-label">ยอดรวมทั้งหมด</span>
                    <strong>฿{money(totals.total)}</strong>
                  </div>
                  <span className="balance-divider" />
                  <div>
                    <span className="balance-stat-label">
                      รับเงินแล้ว <Icon name="check" size={13} />
                    </span>
                    <strong>฿{money(totals.received)}</strong>
                  </div>
                  <button
                    className="share-button"
                    onClick={() => void share()}
                  >
                    <Icon name="copy" size={16} />
                    <span>คัดลอกสรุป</span>
                  </button>
                </div>
                <div className="balance-decoration" aria-hidden="true">
                  <div className="deco-ring" />
                  <div className="deco-coin coin-one">฿</div>
                  <div className="deco-coin coin-two">฿</div>
                  <span className="deco-star">✧</span>
                </div>
              </section>
              <section className="payment-overview panel">
                <div className="section-top">
                  <h2>สถานะของเดือนนี้</h2>
                  <span className="small-icon">
                    <Icon name="wallet" size={18} />
                  </span>
                </div>
                <div className="payment-count">
                  <strong>
                    {totals.paid.length}
                    <span> / {totals.items.length}</span>
                  </strong>
                  <span>รายการที่รับเงินแล้ว</span>
                </div>
                <div className="progress-track">
                  <span
                    style={{
                      width: `${totals.total ? (totals.received / totals.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                <div className="payment-overview-bottom">
                  <span>
                    <i className="legend-dot green" />
                    รับแล้ว{" "}
                    {Math.round(
                      totals.total
                        ? (totals.received / totals.total) * 100
                        : 0,
                    )}
                    %
                  </span>
                  <span>
                    รอรับอีก{" "}
                    <strong>
                      {totals.items.length - totals.paid.length}
                    </strong>{" "}
                    รายการ
                  </span>
                </div>
                <div className="little-note">
                  <Icon name="spark" size={15} />
                  {totals.remaining > 0
                    ? "อัปเดตทีละรายการ ก็ไม่ตกหล่นแล้ว"
                    : "ไม่มีอะไรค้าง สบายใจได้เลย"}
                </div>
              </section>
            </div>
            <div className="category-grid">
              {groups.map((group) => (
                <button
                  className={`category-card ${group.type} ${filter === group.type ? "selected" : ""}`}
                  key={group.type}
                  onClick={() => {
                    setFilter(filter === group.type ? "all" : group.type);
                    document.getElementById("monthly-items")?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }}
                >
                  <span className={`category-icon ${group.type}`}>
                    <Icon name={typeIcon[group.type]} size={22} />
                  </span>
                  <div>
                    <span className="category-title">
                      {snapshotSource && group.type === "recurring"
                        ? "ยอดรายเดือน"
                        : TYPE_LABELS[group.type]}{" "}
                      <span>{group.items.length} รายการ</span>
                    </span>
                    <strong>฿{money(group.amount)}</strong>
                    <p>
                      {snapshotSource && group.type === "recurring"
                        ? "ชีตไม่ได้ระบุจำนวนงวด"
                        : group.type === "recurring"
                          ? "ยอดประจำที่ดูแลกันทุกเดือน"
                          : group.type === "installment"
                            ? "ค่อย ๆ ผ่อน เดี๋ยวก็ครบ"
                            : "ฝากจ่ายก่อน แล้วค่อยคืนกัน"}
                    </p>
                  </div>
                  <Icon
                    name="chevron"
                    size={17}
                    className="category-chevron"
                  />
                </button>
              ))}
            </div>
          </>

          <div className="details-grid">
            <section className="panel expense-panel" id="monthly-items">
              <div className="section-top expense-heading">
                <div>
                  <h2>
                    รายการเดือนนี้{" "}
                    <span className="count-pill">{totals.items.length}</span>
                  </h2>
                  <p>ทุกรายการชัดเจน ไม่มีลืม</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => {
                    download(
                      "\uFEFF" +
                      [
                        ["รายการ", "ประเภท", "จำนวนเงิน", "เดือน", "สถานะ"],
                        ...totals.items.map((item) => [
                          item.name,
                          TYPE_LABELS[item.type],
                          item.amount,
                          month,
                          ledger.payments[paymentKey(item.id, month)]
                            ? "รับแล้ว"
                            : "รอรับเงิน",
                        ]),
                      ]
                        .map((row) =>
                          row
                            .map((v) =>
                              csvCell(
                                typeof v === "string" && /^[=+@-]/.test(v)
                                  ? `'${v}`
                                  : v,
                              ),
                            )
                            .join(","),
                        )
                        .join("\r\n"),
                      `thao-rai-${month}.csv`,
                      "text/csv;charset=utf-8",
                    );
                    notify("ดาวน์โหลดสรุปรายเดือนแล้ว");
                  }}
                >
                  <Icon name="download" size={16} />
                  <span>ส่งออก</span>
                </button>
              </div>
              <div className="table-toolbar">
                <div className="filter-tabs" aria-label="กรองประเภทรายการ">
                  {(
                    ["all", "recurring", "installment", "oneoff"] as Filter[]
                  ).map((type) => (
                    <button
                      className={filter === type ? "selected" : ""}
                      onClick={() => setFilter(type)}
                      key={type}
                      aria-pressed={filter === type}
                    >
                      {type === "all"
                        ? "ทั้งหมด"
                        : type === "recurring"
                          ? "ประจำ"
                          : type === "installment"
                            ? "ผ่อนชำระ"
                            : "เฉพาะเดือน"}
                    </button>
                  ))}
                </div>
                <label className="search-control">
                  <Icon name="search" size={16} />
                  <input
                    aria-label="ค้นหารายการ"
                    placeholder="ค้นหารายการ..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              </div>

              <div className="table-scroll">
                <table
                  className="expense-table"
                  data-editable={!remote || undefined}
                >
                  <thead>
                    <tr>
                      <th>รายการ</th>
                      <th>ประเภท</th>
                      <th className="amount-cell">จำนวนเงิน</th>
                      <th>สถานะ</th>
                      {!remote && (
                        <th className="edit-cell">
                          <span className="sr-only">แก้ไข</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {shownItems.map((item) => {
                      const paid = Boolean(
                        ledger.payments[paymentKey(item.id, month)],
                      );
                      return (
                        <tr key={item.id}>
                          <td data-label="รายการ">
                            <div className="item-name-cell">
                              <span className={`item-icon ${item.type}`}>
                                <Icon name={itemIcon(item)} size={19} />
                              </span>
                              <div>
                                <strong>{item.name}</strong>
                                <span>
                                  {item.type === "installment"
                                    ? item.sourceMonth
                                      ? month >= item.sourceMonth
                                        ? `งวดที่ ${installmentNumber(item, month)}/${item.totalMonths} · ผ่อนแล้ว ${item.paidMonths} งวด · `
                                        : `ผ่อนแล้ว ${item.paidMonths}/${item.totalMonths} งวด · `
                                      : `งวดที่ ${item.paidMonths + monthDiff(item.startMonth, month) + 1}/${item.totalMonths} · `
                                    : ""}
                                  {item.note || `ครบกำหนดวันที่ ${item.dueDay}`}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td data-label="ประเภท">
                            <span className={`type-pill ${item.type}`}>
                              {item.type === "recurring"
                                ? "ประจำ"
                                : item.type === "installment"
                                  ? "ผ่อนชำระ"
                                  : "เฉพาะเดือน"}
                            </span>
                          </td>
                          <td className="amount-cell" data-label="จำนวนเงิน">
                            <strong>{money(item.amount)}</strong>
                            <span className="baht-label"> ฿</span>
                          </td>
                          <td data-label="สถานะ">
                            <button
                              className={`payment-status ${paid ? "paid" : "unpaid"}`}
                              onClick={() => togglePaid(item)}
                              aria-label={`${item.name}: ${paid ? "รับแล้ว กดเพื่อยกเลิก" : "รอรับเงิน กดเพื่อบันทึกรับเงิน"}`}
                              aria-pressed={paid}
                              title={
                                remote
                                  ? snapshotSource
                                    ? "อ้างอิงวันที่รับเงินในคอลัมน์ E ของชีต"
                                    : "แก้ไขสถานะในคอลัมน์ paidFor ของ Google Sheet"
                                  : "กดเพื่อเปลี่ยนสถานะ"
                              }
                            >
                              {paid ? (
                                <Icon name="check" size={13} />
                              ) : (
                                <span className="status-dot" />
                              )}
                              {paid
                                ? "รับแล้ว"
                                : snapshotSource
                                  ? "ไม่มีบันทึกรับ"
                                  : "รอรับเงิน"}
                            </button>
                          </td>
                          {!remote && (
                            <td className="edit-cell">
                              <button
                                className="icon-button subtle"
                                aria-label={`แก้ไข ${item.name}`}
                                onClick={() => {
                                  setEditing(item);
                                  setModal("item");
                                }}
                              >
                                <Icon name="edit" size={15} />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {shownItems.length === 0 && (
                <div className="empty-state">
                  <span className="empty-icon">
                    <Icon
                      name={query || filter !== "all" ? "search" : "list"}
                      size={28}
                    />
                  </span>
                  <strong>
                    {query || filter !== "all" || paymentFilter !== "all"
                      ? "ยังไม่พบรายการที่ค้นหา"
                      : "เดือนนี้ยังไม่มีรายการ"}
                  </strong>
                  <p>
                    {query || filter !== "all" || paymentFilter !== "all"
                      ? "ลองเปลี่ยนคำค้นหาหรือตัวกรองดูนะ"
                      : "เพิ่มรายการแรก แล้วให้เราช่วยสรุปยอดให้"}
                  </p>
                  <button
                    className="text-button"
                    onClick={
                      query || filter !== "all" || paymentFilter !== "all"
                        ? () => {
                          setQuery("");
                          setFilter("all");
                          setPaymentFilter("all");
                        }
                        : remote
                          ? () =>
                            window.open(
                              SHEET_URL,
                              "_blank",
                              "noopener,noreferrer",
                            )
                          : openNew
                    }
                  >
                    {query || filter !== "all" || paymentFilter !== "all"
                      ? "ล้างตัวกรอง"
                      : remote
                        ? "เปิด Google Sheet"
                        : "+ เพิ่มรายการแรก"}
                  </button>
                </div>
              )}
              <div className="table-footer">
                <span>
                  รวม {shownItems.length} รายการ
                  {filter !== "all" ? ` · ${TYPE_LABELS[filter]}` : ""}
                </span>
                <strong>฿{money(sum(shownItems))}</strong>
              </div>
            </section>
            <aside className="insights-column">
              <section className="panel breakdown-panel">
                <div className="section-top">
                  <h2>สัดส่วนรายจ่าย</h2>
                  <Icon name="pie" size={17} />
                </div>
                <div className="donut-wrap">
                  <div
                    className="donut"
                    role="img"
                    aria-label={groups
                      .map(
                        (g) =>
                          `${TYPE_LABELS[g.type]} ${money(g.amount)} บาท`,
                      )
                      .join(", ")}
                    style={{
                      background: totals.total
                        ? `conic-gradient(#527e6c 0 ${(groups[0].amount / totals.total) * 100}%, #a0bca9 ${(groups[0].amount / totals.total) * 100}% ${((groups[0].amount + groups[1].amount) / totals.total) * 100}%, #e5c995 ${((groups[0].amount + groups[1].amount) / totals.total) * 100}% 100%)`
                        : "#ebefec",
                    }}
                  >
                    <div className="donut-center">
                      <span>ทั้งหมด</span>
                      <strong>{totals.items.length}</strong>
                      <span>รายการ</span>
                    </div>
                  </div>
                </div>
                <div className="breakdown-legend">
                  {groups.map((g) => (
                    <div key={g.type}>
                      <span>
                        <i className={`legend-dot ${g.type}`} />
                        {TYPE_LABELS[g.type]}
                      </span>
                      <strong>
                        {totals.total
                          ? Math.round((g.amount / totals.total) * 100)
                          : 0}
                        <small>%</small>
                      </strong>
                    </div>
                  ))}
                </div>
              </section>
              <section className="panel installment-preview">
                <div className="section-top">
                  <h2>รายการผ่อนเดือนนี้</h2>
                  <Icon name="spark" size={18} />
                </div>
                {[...installments]
                  .filter((item) => isDue(item, month))
                  .sort(
                    (a, b) =>
                      a.totalMonths -
                      installmentPaid(a, ledger.payments, month) -
                      (b.totalMonths -
                        installmentPaid(b, ledger.payments, month)),
                  )
                  .map((item) => {
                    const paid = installmentPaid(
                      item,
                      ledger.payments,
                      month,
                    );
                    return (
                      <div className="mini-installment" key={item.id}>
                        <div>
                          <span>{item.name}</span>
                          <strong>
                            {paid}
                            <small>/{item.totalMonths}</small>
                          </strong>
                        </div>
                        <div className="progress-track">
                          <span
                            style={{
                              width: `${(paid / item.totalMonths) * 100}%`,
                            }}
                          />
                        </div>
                        <p>เหลืออีก {item.totalMonths - paid} งวด สู้ ๆ นะ!</p>
                      </div>
                    );
                  })}
                {!installments.some((item) => isDue(item, month)) && (
                  <p className="muted">เดือนนี้ไม่มีรายการผ่อน</p>
                )}
              </section>
            </aside>
          </div>

          <footer className="page-footer">
            <div>
              <span
                className={`status-dot ${sheet.status === "connected" ? "green" : ""}`}
              />
              {sheet.status === "connected"
                ? `Google Sheets · ซิงก์ทุก 1 นาที${sheet.syncedAt ? ` · ล่าสุด ${new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit" }).format(new Date(sheet.syncedAt))}` : ""}`
                : "กำลังแสดงข้อมูลที่ซิงก์ล่าสุด"}
              <button
                className="footer-connect"
                onClick={() => setModal("connect")}
              >
                {remote ? "รายละเอียด" : "เชื่อมต่อชีต"}
                <Icon name="arrow" size={12} />
              </button>
            </div>
            <span>
              ทำให้เรื่องเงิน เป็นเรื่องสบายใจ <Icon name="heart" size={12} />
            </span>
          </footer>
        </main>
      </div>

      {toast && (
        <div
          className={`toast ${toast.error ? "error" : ""}`}
          role={toast.error ? "alert" : "status"}
        >
          <Icon name={toast.error ? "info" : "check"} size={18} />
          <span>{toast.message}</span>
          <button aria-label="ปิดข้อความ" onClick={() => setToast(null)}>
            <Icon name="close" size={15} />
          </button>
        </div>
      )}
      {modal === "item" && (
        <Modal
          title={editing ? "แก้ไขรายการ" : "เพิ่มรายการใหม่"}
          onClose={() => setModal(null)}
        >
          <ItemForm
            key={editing?.id ?? "new"}
            item={editing}
            month={month}
            onSave={(item) => {
              const items = editing
                ? local.items.map((i) => (i.id === item.id ? item : i))
                : [...local.items, item];
              if (
                commit(
                  { ...local, items },
                  editing ? "แก้ไขรายการแล้ว" : "เพิ่มรายการเรียบร้อยแล้ว",
                )
              )
                setModal(null);
            }}
            onDelete={
              editing
                ? () => {
                  const items = local.items.filter(
                    (i) => i.id !== editing.id,
                  );
                  const payments = Object.fromEntries(
                    Object.entries(local.payments).filter(
                      ([key]) => !key.startsWith(`${editing.id}:`),
                    ),
                  );
                  if (commit({ ...local, items, payments }, "ลบรายการแล้ว"))
                    setModal(null);
                }
                : undefined
            }
          />
        </Modal>
      )}
      {modal === "connect" && (
        <Modal title="เชื่อมต่อ Google Sheets" onClose={() => setModal(null)}>
          <Connection sheet={sheet} onSync={sync} onTemplate={template} />
        </Modal>
      )}
      {modal === "share" && (
        <Modal title="สรุปพร้อมส่งให้พี่" onClose={() => setModal(null)}>
          <p className="modal-intro">เลือกและคัดลอกข้อความด้านล่างไปส่งได้เลย</p>
          <textarea
            className="share-text"
            aria-label="สรุปยอดรายเดือน"
            readOnly
            value={shareText()}
            onFocus={(e) => e.target.select()}
            rows={15}
          />
        </Modal>
      )}
    </div>
  );
}

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          const bounds = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < bounds.left ||
            e.clientX > bounds.right ||
            e.clientY < bounds.top ||
            e.clientY > bounds.bottom
          )
            onClose();
        }
      }}
      aria-labelledby="modal-title"
    >
      <div className="modal-header">
        <h2 id="modal-title">{title}</h2>
        <button className="icon-button" aria-label="ปิดหน้าต่าง" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function ItemForm({
  item,
  month,
  onSave,
  onDelete,
}: {
  item: Item | null;
  month: string;
  onSave: (item: Item) => void;
  onDelete?: () => void;
}) {
  const [type, setType] = useState<ItemType>(item?.type ?? "recurring");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    try {
      onSave(
        validateItem({
          id: item?.id ?? crypto.randomUUID(),
          name: String(data.get("name")),
          type,
          amount: Number(data.get("amount")),
          startMonth: String(data.get("startMonth")),
          totalMonths:
            type === "installment" ? Number(data.get("totalMonths")) : 0,
          paidMonths:
            type === "installment" ? Number(data.get("paidMonths")) : 0,
          dueDay: Number(data.get("dueDay")),
          note: String(data.get("note")),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "ข้อมูลไม่ถูกต้อง");
    }
  }
  return (
    <form className="item-form" onSubmit={submit}>
      <p className="modal-intro">จดไว้ตรงนี้ แล้วให้เราช่วยคิดยอดให้</p>
      <div className="form-type-picker">
        {(["recurring", "installment", "oneoff"] as ItemType[]).map((t) => (
          <button
            className={type === t ? "selected" : ""}
            type="button"
            key={t}
            onClick={() => setType(t)}
            aria-pressed={type === t}
          >
            <Icon name={typeIcon[t]} size={18} />
            {t === "recurring"
              ? "ประจำ"
              : t === "installment"
                ? "ผ่อนชำระ"
                : "เฉพาะเดือน"}
          </button>
        ))}
      </div>
      <label>
        ชื่อรายการ
        <input
          name="name"
          defaultValue={item?.name}
          placeholder="เช่น ค่าอาหาร ค่ารถ หรือฝากซื้อของ"
          maxLength={150}
          required
          autoFocus
        />
      </label>
      <div className="form-row">
        <label>
          จำนวนเงินต่อเดือน (บาท)
          <input
            name="amount"
            type="number"
            min="0.01"
            max="100000000"
            step="0.01"
            defaultValue={item?.amount}
            placeholder="0.00"
            required
          />
        </label>
        <label>
          ครบกำหนดวันที่
          <input
            name="dueDay"
            type="number"
            min="1"
            max="31"
            defaultValue={item?.dueDay ?? 5}
            required
          />
        </label>
      </div>
      <label>
        {type === "oneoff" ? "เดือนที่ต้องคืนเงิน" : "เดือนเริ่มต้นในแอป"}
        <input
          name="startMonth"
          type="month"
          min="1900-01"
          max="2200-12"
          defaultValue={item?.startMonth ?? month}
          required
        />
      </label>
      {type === "installment" && (
        <>
          <div className="form-row">
            <label>
              จำนวนงวดทั้งหมด
              <input
                name="totalMonths"
                type="number"
                min="1"
                max="1200"
                defaultValue={item?.totalMonths || 12}
                required
              />
            </label>
            <label>
              จ่ายแล้วก่อนเดือนเริ่มต้น
              <input
                name="paidMonths"
                type="number"
                min="0"
                max="1200"
                defaultValue={item?.paidMonths ?? 0}
                required
              />
            </label>
          </div>
          <p className="form-help">
            เช่น ผ่อน 12 งวด จ่ายมาแล้ว 3 งวดก่อนเริ่มใช้แอป แอปจะเริ่มที่งวด 4
            และสร้างรายการให้อีก 9 เดือน
          </p>
        </>
      )}
      <label>
        หมายเหตุ <span className="optional">(ไม่บังคับ)</span>
        <textarea
          name="note"
          rows={2}
          maxLength={1000}
          defaultValue={item?.note}
          placeholder="รายละเอียดเล็ก ๆ กันลืม"
        />
      </label>
      {item && (
        <p className="form-help">การแก้ไขมีผลกับรายการนี้ในทุกเดือน รวมถึงข้อมูลย้อนหลัง</p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <button className="button button-primary modal-submit" type="submit">
        <Icon name="check" size={18} />
        {item ? "บันทึกการแก้ไข" : "เพิ่มรายการ"}
      </button>
      {onDelete && (
        <div className="delete-section">
          {confirmDelete ? (
            <>
              <p>ลบรายการนี้และประวัติรับเงินทุกเดือนหรือไม่? ย้อนกลับไม่ได้</p>
              <button
                type="button"
                className="button danger"
                onClick={onDelete}
              >
                ยืนยันลบรายการ
              </button>
              <button
                type="button"
                className="text-button"
                onClick={() => setConfirmDelete(false)}
              >
                เก็บรายการไว้
              </button>
            </>
          ) : (
            <button
              className="text-button danger-text"
              type="button"
              onClick={() => setConfirmDelete(true)}
            >
              <Icon name="trash" size={15} />
              ลบรายการนี้
            </button>
          )}
        </div>
      )}
    </form>
  );
}

function Connection({
  sheet,
  onSync,
  onTemplate,
}: {
  sheet: SheetState;
  onSync: () => Promise<void>;
  onTemplate: () => void;
}) {
  return (
    <div className="connection-content">
      <p className="modal-intro">
        แก้ข้อมูลที่ Google Sheet แล้วสรุปยอดที่นี่ อัปเดตอัตโนมัติทุก 1 นาทีขณะเปิดแอป
      </p>
      <a
        className="sheet-source"
        href={SHEET_URL}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span className="settings-icon">
          <Icon name="sheet" size={24} />
        </span>
        <span>
          <strong>ชีตค่าใช้จ่ายของเรา</strong>
          <small>แท็บที่เลือก · gid 956712170</small>
        </span>
        <Icon name="external" size={17} />
      </a>
      {sheet.status === "connected" ? (
        <div className="connected-info">
          <Icon name="check" size={25} />
          <strong>เชื่อมต่อกับ {sheet.sheetName} แล้ว</strong>
          <p>
            ข้อมูลเป็นแบบอ่านอย่างเดียว หากต้องการเพิ่มหรือแก้ไขรายการให้ทำใน Google Sheet
            {sheet.ledger?.source
              ? "คอลัมน์ E คือวันที่จ่ายแล้ว คอลัมน์ C/D คือผ่อนแล้ว/ทั้งหมด ระบบเลื่อนรอบเมื่อทุกรายการจ่ายครบแล้ว สำหรับรายการใหม่ให้ใส่เดือนเริ่มคิดในคอลัมน์ H เช่น 2027-02"
              : "สถานะรับเงินใช้คอลัมน์ paidFor เช่น 2026-11;2026-12"}
          </p>
          {sheet.ledger?.source && (
            <div className="history-instructions">
              <strong>บันทึกประวัติแบบไม่เขียนทับ</strong>
              <p>
                สร้างแท็บชื่อ “ประวัติรับเงิน” ในไฟล์เดิม ใช้คอลัมน์ รายการ, เดือน, วันที่รับเงิน,
                จำนวนเงิน แล้วเพิ่มหนึ่งแถวต่อรายการต่อเดือน เช่น เดือน 2027-01
                กับวันที่รับเงินจริง 20/1/70 ระบบจะแยกเดือนเรียกเก็บออกจากวันที่จ่าย
                และเก็บยอดย้อนหลังไว้
              </p>
              <p>
                รายการเฉพาะเดือน: H = 2027-01 และ I = oneoff สำหรับรายการผ่อน
                เมื่อรับเงินแล้วให้ปรับจำนวนงวดสะสมใน C และยอดคงเหลือจริงใน F ตามเดิมด้วย
              </p>
              <a
                className="button button-outline"
                href="/receipt-history-template.csv"
                download
              >
                ดาวน์โหลดหัวตารางประวัติรับเงิน
              </a>
            </div>
          )}
          <button
            className="button button-outline"
            onClick={() => void onSync()}
          >
            <Icon name="refresh" size={16} />
            ตรวจสอบข้อมูลล่าสุด
          </button>
        </div>
      ) : (
        <>
          <div className="setup-banner">
            <Icon name="info" size={19} />
            <span>{sheet.error || "ยังไม่ได้ตั้งค่าการเชื่อมต่อบนเซิร์ฟเวอร์"}</span>
          </div>
          <ol className="setup-steps">
            <li>
              <strong>เตรียมสิทธิ์อ่านชีต</strong>
              <p>
                สร้าง service account ใน Google Cloud เปิด Google Sheets API
                แล้วแชร์ชีตให้อีเมล service account แบบ Viewer
              </p>
            </li>
            <li>
              <strong>ตั้งค่าบนเซิร์ฟเวอร์ครั้งเดียว</strong>
              <p>
                ใส่ข้อมูล service account และรหัสชีตใน .env หรือ .env.local
                จากนั้นเริ่มเซิร์ฟเวอร์ใหม่ ดูขั้นตอนครบใน README
              </p>
            </li>
            <li>
              <strong>ตรวจสอบรูปแบบคอลัมน์</strong>
              <p>
                ใช้ id, name, type, amount, startMonth และข้อมูลผ่อนตาม README
                เพิ่มในแท็บใหม่ได้โดยเก็บข้อมูลเดิมไว้
              </p>
            </li>
          </ol>
          <div className="settings-button-row">
            <button className="button button-outline" onClick={onTemplate}>
              <Icon name="download" size={16} />
              ดาวน์โหลดหัวตาราง
            </button>
            <button
              className="button button-primary"
              onClick={() => void onSync()}
            >
              <Icon name="refresh" size={16} />
              ตรวจสอบอีกครั้ง
            </button>
          </div>
        </>
      )}
      <div className="settings-hint">
        <Icon name="lock" size={16} />
        <span>
          กุญแจ service account เก็บฝั่งเซิร์ฟเวอร์เท่านั้น ไม่ต้องกรอกรหัสผ่าน Google ในแอปนี้
        </span>
      </div>
    </div>
  );
}
