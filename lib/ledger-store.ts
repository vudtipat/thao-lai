"use client";
import { validateLedger, type Ledger } from "./ledger";
const KEY = "thao-rai-ledger-v1";
const EVENT = "thao-rai-change";
const serverSnapshot: Ledger = {
  version: 1,
  items: [],
  payments: {},
  isDemo: false,
};
let cached: Ledger | undefined;
let readError = "";
export function subscribe(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) {
      cached = undefined;
      callback();
    }
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}
export function getSnapshot() {
  if (cached) return cached;
  try {
    const saved = localStorage.getItem(KEY);
    const ledger = saved ? validateLedger(JSON.parse(saved)) : serverSnapshot;
    cached = ledger.isDemo ? serverSnapshot : ledger;
    readError = "";
  } catch {
    readError =
      "ไม่สามารถอ่านข้อมูลที่บันทึกไว้ได้ กรุณาสำรองข้อมูลเดิมก่อนเริ่มใหม่ หรือเปิดใช้พื้นที่จัดเก็บของเบราว์เซอร์";
    cached = { version: 1, items: [], payments: {}, isDemo: false };
  }
  return cached;
}
export const getServerSnapshot = () => serverSnapshot;
export const getStorageError = () => readError;
export function getRawBackup() {
  return localStorage.getItem(KEY);
}
export function saveLedger(ledger: Ledger, replaceUnreadable = false) {
  if (readError && !replaceUnreadable) {
    throw new Error(
      "ข้อมูลเดิมอ่านไม่ได้ จึงยังไม่บันทึกทับ กรุณาดาวน์โหลดข้อมูลเดิมแล้วเรียกคืนไฟล์สำรองที่ถูกต้องในหน้าตั้งค่า",
    );
  }
  try {
    const valid = validateLedger(ledger);
    localStorage.setItem(KEY, JSON.stringify(valid));
    cached = valid;
    readError = "";
    window.dispatchEvent(new Event(EVENT));
  } catch (error) {
    if (error instanceof DOMException)
      throw new Error(
        "บันทึกไม่สำเร็จ พื้นที่จัดเก็บอาจเต็มหรือถูกปิดใช้งาน กรุณาสำรองข้อมูลก่อน",
      );
    throw error;
  }
}
