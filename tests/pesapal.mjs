import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
test("Pesapal sandbox fixture verifies USD and UGX, HMAC, wrong amounts and concurrent retries", async (t) => {
  const port = 21000 + Math.floor(Math.random() * 5000),
    base = "http://127.0.0.1:" + port;
  const dir = mkdtempSync(join(tmpdir(), "pesapal-")),
    file = join(dir, "db.sqlite"),
    secret = randomUUID();
  const app = spawn(
    process.execPath,
    [
      "--require",
      "./tests/pesapal-fixture.cjs",
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        VERCEL: "",
        APP_URL: "https://example.org",
        SQLITE_FILE: file,
        POSTGRES_URL: "",
        DATABASE_URL: "",
        SUPABASE_DB_URL: "",
        AKIBA_SIMULATOR: "0",
        DEMO_CHECKOUT: "0",
        PESAPAL_CONSUMER_KEY: "fixture",
        PESAPAL_CONSUMER_SECRET: "mock",
        PESAPAL_IPN_ID: "fixture",
        PESAPAL_LIVE: "0",
        PESAPAL_WEBHOOK_SECRET: secret,
      },
    },
  );
  t.after(() => {
    app.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  let cookie;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(base + "/vault");
      if (r.ok) {
        cookie = r.headers.get("set-cookie").split(";")[0];
        break;
      }
    } catch {}
    await delay(125);
  }
  assert.ok(cookie);
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  db.exec(`
 INSERT INTO members(id,email) VALUES ('owner','seller@example.org');
 INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) VALUES('owner','vendor','256771230001','mtn','Seller',1,0);
 INSERT INTO products VALUES('product','owner','Guide','Example',12000,'',1,0),('usd','owner','Book','Example',2000,'Lessons',1,0);
 INSERT INTO details VALUES('product','digital','scholar','',''),('usd','digital','scholar','','');
 INSERT INTO ak_assets VALUES('asset','owner','guide.pdf','pdf',1000,1,3,0);
 INSERT INTO ak_listings VALUES('product','guide','English',NULL,'asset',0,'','scholar');
 INSERT INTO ak_tiers VALUES('product','Full access','Guide',12000,'asset');`);
  function notify(row, valid = true) {
    const body = JSON.stringify({
      OrderTrackingId: row.tracking,
      OrderMerchantReference: row.id,
    });
    return fetch(base + "/api/pesapal/webhook", {
      method: "POST",
      headers: {
        "x-akiba-signature": createHmac("sha256", valid ? secret : "invalid")
          .update(body)
          .digest("hex"),
      },
      body,
    });
  }
  for (const phone of ["0751230009", "0751230003"]) {
    const r = await fetch(base + "/api/v1/checkout", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        phone,
        network: "mtn",
        name: "Test",
        tier: "Full access",
        product: "product",
        amount: 9600,
        code: "AKIBA20",
        requestKey: randomUUID(),
      }),
    });
    const result = await r.json();
    assert.equal(r.status, 202, JSON.stringify(result));
    const row = db
      .prepare("SELECT * FROM ak_pesapal WHERE id=?")
      .get(result.id);
    assert.equal(row.amount, 9600);
    assert.equal(row.redirect, result.url);
    assert.equal((await notify(row, false)).status, 401);
    if (phone.endsWith("9")) {
      assert.equal((await notify(row)).status, 409);
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM ak_licenses").get().n,
        0,
      );
    } else {
      const responses = await Promise.all([notify(row), notify(row)]);
      assert.deepEqual(
        responses.map((r) => r.status),
        [200, 200],
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM ak_licenses").get().n,
        1,
      );
      assert.equal(
        db.prepare("SELECT amount FROM ak_transfers").get().amount,
        8640,
      );
    }
  }
  const buy = await fetch(base + "/api/buy", {
    method: "POST",
    body: new URLSearchParams({
      email: "guest@example.org",
      id: "usd",
      code: "SUMMIT50",
    }),
    redirect: "manual",
  });
  assert.equal(buy.status, 303);
  const row = db.prepare("SELECT * FROM ak_pesapal WHERE currency='USD'").get();
  assert.equal(buy.headers.get("location"), row.redirect);
  const params = new URLSearchParams({
    OrderTrackingId: row.tracking,
    OrderMerchantReference: row.id,
  });
  const responses = await Promise.all([
    notify(row),
    fetch(base + "/api/pesapal/ipn?" + params),
    fetch(base + "/api/pesapal/return?" + params, { redirect: "manual" }),
  ]);
  assert.deepEqual(
    responses.map((r) => r.status),
    [200, 200, 303],
  );
  assert.deepEqual(
    db
      .prepare("SELECT amount,fee FROM receipts")
      .all()
      .map((r) => ({ ...r })),
    [{ amount: 1000, fee: 100 }],
  );
});
