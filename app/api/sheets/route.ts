import { JWT } from "google-auth-library";
import { connection, NextResponse } from "next/server";
import { applyPaymentHistory, parseSheetRows } from "@/lib/ledger";

let client: JWT | undefined;
let snapshot:
  | {
      ledger: ReturnType<typeof parseSheetRows>;
      syncedAt: string;
      sheetName: string;
    }
  | undefined;
let lastRead = 0;
let pending: Promise<NonNullable<typeof snapshot>> | undefined;
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
async function readSheet() {
  const sheetId = process.env.GOOGLE_SHEET_ID!;
  client ??= new JWT({
    email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
    key: process.env.GOOGLE_PRIVATE_KEY!.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
  });
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}`;
  const meta = await client.request<{
    sheets: { properties: { sheetId: number; title: string } }[];
  }>({
    url: `${base}?fields=sheets.properties`,
    timeout: 10_000,
    retry: false,
  });
  const gid = Number(process.env.GOOGLE_SHEET_GID ?? "956712170");
  const sheet = meta.data.sheets.find((s) => s.properties.sheetId === gid);
  if (!sheet) throw new Error("ไม่พบแท็บที่ระบุ กรุณาตรวจสอบ GOOGLE_SHEET_GID");
  const range = `'${sheet.properties.title.replace(/'/g, "''")}'!A1:Z5001`;
  const result = await client.request<{ values?: unknown[][] }>({
    url: `${base}/values/${encodeURIComponent(range)}?valueRenderOption=FORMATTED_VALUE`,
    timeout: 10_000,
    retry: false,
  });
  const rows = result.data.values ?? [];
  if (rows.length > 5000)
    throw new Error("รองรับสูงสุด 4,999 รายการ กรุณาลดจำนวนแถว");
  let ledger = parseSheetRows(
    rows,
    process.env.GOOGLE_BILLING_START_MONTH ||
      process.env.GOOGLE_BILLING_MONTH ||
      undefined,
  );
  const history = meta.data.sheets.find(
    (s) => s.properties.title === "ประวัติรับเงิน",
  );
  if (history && ledger.source) {
    const historyRange = `'${history.properties.title.replace(/'/g, "''")}'!A1:D5001`;
    const result = await client.request<{ values?: unknown[][] }>({
      url: `${base}/values/${encodeURIComponent(historyRange)}?valueRenderOption=FORMATTED_VALUE`,
      timeout: 10_000,
      retry: false,
    });
    const historyRows = result.data.values ?? [];
    if (historyRows.length > 5000)
      throw new Error("ประวัติรับเงินรองรับสูงสุด 4,999 รายการ");
    ledger = applyPaymentHistory(ledger, historyRows);
  }
  return {
    ledger,
    syncedAt: new Date().toISOString(),
    sheetName: sheet.properties.title,
  };
}
export async function GET() {
  await connection();
  const configured = Boolean(
    process.env.GOOGLE_SHEET_ID &&
    process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL &&
    process.env.GOOGLE_PRIVATE_KEY,
  );
  if (!configured)
    return NextResponse.json(
      {
        configured: false,
        error: "ยังไม่ได้ตั้งค่าการเชื่อมต่อ Google Sheets บนเซิร์ฟเวอร์",
      },
      { headers },
    );
  try {
    if (!snapshot || Date.now() - lastRead >= 55_000) {
      pending ??= readSheet();
      try {
        snapshot = await pending;
        lastRead = Date.now();
      } finally {
        pending = undefined;
      }
    }
    return NextResponse.json({ configured: true, ...snapshot }, { headers });
  } catch (error) {
    const status =
      error && typeof error === "object" && "status" in error
        ? Number(error.status)
        : 0;
    const message =
      status === 403
        ? "ไม่มีสิทธิ์อ่านชีต กรุณาเปิด Google Sheets API และแชร์ชีตให้ service account แบบ Viewer"
        : status === 404
          ? "ไม่พบชีต กรุณาตรวจสอบรหัสชีตและสิทธิ์การเข้าถึง"
          : error instanceof Error &&
              (error.message.startsWith("ประวัติรับเงิน") ||
                error.message.startsWith("แถว ") ||
                error.message.startsWith("ไม่พบ") ||
                error.message.startsWith("รองรับ") ||
                error.message.startsWith("ชีต"))
            ? error.message
            : "อ่าน Google Sheet ไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อและข้อมูลรับรองบนเซิร์ฟเวอร์";
    return NextResponse.json(
      { configured: true, error: message },
      { status: 502, headers },
    );
  }
}
