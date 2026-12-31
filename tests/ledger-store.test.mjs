import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { makeDemo } from "./fixtures/demo-ledger.mjs";

// Resolve the same extensionless import that Next.js resolves in the app.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./ledger" && context.parentURL?.includes("/lib/ledger-store.ts"))
      return nextResolve("./ledger.ts", context);
    return nextResolve(specifier, context);
  },
});

let caseNumber = 0;
async function loadStore(t, saved = null) {
  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: () => saved,
    setItem: () => assert.fail("reading a ledger must not overwrite saved data"),
  };
  t.after(() => {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  });
  return import(`../lib/ledger-store.ts?case=${++caseNumber}`);
}

test("server snapshot has no demo items or payments", async (t) => {
  const store = await loadStore(t);
  const snapshot = store.getServerSnapshot();
  assert.equal(snapshot.isDemo, false);
  assert.deepEqual(snapshot.items, []);
  assert.deepEqual(snapshot.payments, {});
  assert.equal(store.getServerSnapshot(), snapshot);
});

test("a new browser starts empty and returns a stable snapshot", async (t) => {
  const store = await loadStore(t);
  const snapshot = store.getSnapshot();
  assert.deepEqual(snapshot, { version: 1, items: [], payments: {}, isDemo: false });
  assert.equal(store.getSnapshot(), snapshot);
});

test("old saved demo data is ignored without deleting or overwriting it", async (t) => {
  const store = await loadStore(t, JSON.stringify(makeDemo("2026-12")));
  const snapshot = store.getSnapshot();
  assert.equal(snapshot.isDemo, false);
  assert.deepEqual(snapshot.items, []);
  assert.deepEqual(snapshot.payments, {});
  assert.equal(store.getStorageError(), "");
});

test("real saved records are preserved", async (t) => {
  const ledger = makeDemo("2026-12");
  ledger.isDemo = false;
  const store = await loadStore(t, JSON.stringify(ledger));
  assert.deepEqual(store.getSnapshot(), ledger);
});

test("unreadable saved data never falls back to demo items", async (t) => {
  const store = await loadStore(t, "not valid JSON");
  assert.deepEqual(store.getSnapshot().items, []);
  assert.ok(store.getStorageError());
  assert.throws(() => store.saveLedger(store.getSnapshot()));
});
