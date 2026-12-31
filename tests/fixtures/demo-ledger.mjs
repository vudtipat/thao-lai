import { isDue, paymentKey, shiftMonth } from "../../lib/ledger.ts";
export function makeDemo(month) {
    const start = shiftMonth(month, -5);
    const raw = [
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
    const payments = {};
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
