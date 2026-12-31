// Run after npm run build. Uses a separate local server with dummy credentials.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";

const port = 3197;
const base = `http://127.0.0.1:${port}`;
const child = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  {
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GOOGLE_SHEET_ID: "test-sheet",
      GOOGLE_SHEET_GID: "0",
      GOOGLE_SERVICE_ACCOUNT_EMAIL: "test@example.invalid",
      GOOGLE_PRIVATE_KEY: "dummy-not-a-private-key",
      APP_PASSWORD: "",
      SESSION_SECRET: "",
    },
  },
);
let serverOutput = "";
child.stdout.on("data", (chunk) => {
  serverOutput += chunk;
});
child.stderr.on("data", (chunk) => {
  serverOutput += chunk;
});
try {
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(base, { signal: AbortSignal.timeout(500) });
      ready = true;
      break;
    } catch {
      /* wait for the local server */
    }
    if (child.exitCode !== null)
      throw new Error(`Test server exited: ${serverOutput}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.ok(ready, "local production server starts");
  const home = await fetch(base);
  const html = await home.text();
  assert.equal(home.status, 200);
  assert.ok(!html.includes("18,450.00"), "homepage must not flash demo totals");
  assert.ok(!html.includes("14,850.00"), "homepage must not flash demo balances");
  assert.ok(!html.includes("ข้อมูลตัวอย่าง"), "homepage must not show demo data");
  for (const text of [
    "เท่าไหร่",
    "ภาพรวมรายเดือน",
    "กำลังโหลดข้อมูล",
  ])
    assert.ok(html.includes(text), `homepage contains ${text}`);

  assert.doesNotMatch(html, /<nav\b|class="sidebar"|class="main-nav"/);
  assert.ok(!html.includes("ตั้งค่าและการเชื่อมต่อ"));
  assert.ok(!html.includes("ดูรายการผ่อนทั้งหมด"));

  // No session or family password is required to reach the Sheets provider.
  const providerFailure = await fetch(base + "/api/sheets");
  assert.equal(providerFailure.status, 502);
  assert.equal(
    providerFailure.headers.get("cache-control"),
    "private, no-store",
  );
  assert.equal(providerFailure.headers.get("set-cookie"), null);
  const failure = await providerFailure.json();
  assert.equal(failure.configured, true);
  assert.ok(!JSON.stringify(failure).includes("dummy-not-a-private-key"));
  assert.equal(failure.ledger, undefined);
  for (const method of ["POST", "DELETE"]) {
    assert.equal((await fetch(base + "/api/auth", { method })).status, 404);
  }
  console.log(
    "HTTP smoke checks passed: loading page without demo data, Sheets access without login, safe provider errors, no session cookies, and removed auth endpoints.",
  );
} finally {
  const exited = once(child, "exit");
  child.kill();
  await exited;
}
