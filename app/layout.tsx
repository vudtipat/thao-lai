import type { Metadata } from "next";
import "./globals.css";
import "./responsive.css";

export const metadata: Metadata = {
  title: "เท่าไหร่ — เรื่องเงิน เคลียร์กันง่าย ๆ",
  description:
    "สรุปยอดรายเดือนสำหรับเราและพี่สาว รายการประจำ รายการผ่อน และเงินที่ฝากจ่าย ครบในที่เดียว",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
