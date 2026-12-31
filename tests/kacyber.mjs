import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function kacyberTest(
  t,
  { base, dir, signIn, secret, account, get },
) {
  const origin = "https://akiba.example.org";
  const file = join(dir, "test.sqlite");
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const provider = (status, overrides = {}) =>
    writeFileSync(file + ".status", JSON.stringify({ status, ...overrides }));
  const requests = () =>
    readFileSync(file + ".log", "utf8")
      .trim()
      .split("\n")
      .map((x) => JSON.parse(x));
  const sellerAccount = account(),
    buyerAccount = account();
  const seller = await signIn("signup", sellerAccount);
  const buyer = await signIn("signup", buyerAccount);
  const owner = one(
    "select id from members where email=?",
    sellerAccount.email,
  ).id;
  const product = randomUUID(),
    event = randomUUID(),
    type = randomUUID(),
    now = Date.now();
  run("INSERT INTO ak_runtime VALUES('seller-verification','optional')");
  run(
    "INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) VALUES(?,'fixture','256771230001','mtn','Creator',1,?)",
    owner,
    now,
  );
  run(
    "INSERT INTO products VALUES(?,?,'Study guide','A short guide',15000,'',1,?)",
    product,
    owner,
    now,
  );
  run(
    "INSERT INTO details(product,category,kind,cover,variants) VALUES(?,'scholar','ebook','','[]')",
    product,
  );
  run(
    "INSERT INTO ak_assets VALUES('file',?,'guide.pdf','pdf',100,1,3,?)",
    owner,
    now,
  );
  run(
    "INSERT INTO ak_listings(product,slug,language,preview,installments,store_key) VALUES(?,'study-guide','English','file',0,'scholar')",
    product,
  );
  run("INSERT INTO ak_tiers VALUES(?,'Basic','Guide',15000,'file')", product);
  run(
    "INSERT INTO ak_events VALUES(?,?,'Conference','Organizer','Venue','Talk','','',?,?,?,?,10,'published',?,?)",
    event,
    owner,
    now + 50000,
    now + 1000000,
    now - 50000,
    now + 50000,
    now,
    now,
  );
  run(
    "INSERT INTO ak_ticket_types VALUES(?,?,'Standard',15000,10)",
    type,
    event,
  );
  run(
    "INSERT INTO ak_runtime VALUES('premium-package:weekly',?)",
    JSON.stringify({
      plan: "weekly",
      published: true,
      version: 1,
      name: "Weekly",
      amount: 15000,
    }),
  );
  const cookie = "ak_device=" + randomUUID();
  const post = async (route, body, identity = cookie, expected = 200) => {
    const result = await fetch(base + "/api/" + route, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: identity },
      body: JSON.stringify(body),
    });
    const data = await result.json();
    assert.equal(result.status, expected, route + JSON.stringify(data));
    return data;
  };
  const callback = async (id, expected, changes = {}, valid = true) => {
    const { session_id } = one(
      "SELECT session_id FROM ak_kacyber_sessions WHERE order_id=?",
      id,
    );
    const body = JSON.stringify(
      {
        event: "checkout.session.completed",
        session_id,
        reference: id,
        amount: 15000,
        currency: "UGX",
        status: "COMPLETED",
        checkoutStatus: "PAID",
        ...changes,
      },
      null,
      2,
    );
    const signature = createHmac("sha256", valid ? secret : "wrong")
      .update(body)
      .digest("hex");
    const r = await fetch(base + "/api/v1/webhooks/kacyber", {
      method: "POST",
      headers: {
        "X-KaCyber-Signature": "sha256=" + signature,
        "Content-Type": "application/json",
      },
      body,
    });
    assert.equal(r.status, expected);
  };
  const order = {
    product,
    tier: "Basic",
    amount: 15000,
    name: "Reader",
    phone: "0771230002",
    requestKey: randomUUID(),
  };
  provider("OPEN");
  const html = await get("/l/" + product, cookie);
  assert.match(html, /KaCyberPay/);
  assert.doesNotMatch(html, /test-only-credential|name="network"/);
  await post("v1/checkout", { ...order, amount: 1 }, cookie, 409);
  const created = await post("v1/checkout", order, cookie, 202);
  const { id } = created;
  assert.match(created.url, /^https:\/\/kacyberpay\.com\/pay\/cs_/);
  assert.deepEqual(await post("v1/checkout", order, cookie, 202), created);
  await post("v1/checkout", { ...order, product: randomUUID() }, cookie, 409);
  assert.equal(requests().length, 1);
  assert.deepEqual(requests()[0], {
    reference: id,
    currency: "UGX",
    amount: 15000,
    title: "AKIBA purchase",
    customer: { phone: "256771230002" },
    allowedMethods: ["MOBILEMONEY", "CARD", "KACYBERPAY"],
    successUrl: origin + "/vault",
    callbackUrl: origin + "/api/v1/webhooks/kacyber",
    cancelUrl: origin + "/vault?payment=closed",
  });
  await post("v1/resume-checkout", { id, amount: 15000 }, buyer, 409);
  assert.equal(
    (await post("v1/resume-checkout", { id, amount: 15000 })).url,
    created.url,
  );
  assert.match(
    await get("/vault?payment=success", cookie),
    /Resume KaCyberPay checkout/,
  );
  await callback(id, 403, {}, false);
  for (const fields of [
    { amount: 100 },
    { currency: "USD" },
    { session_id: randomUUID() },
  ])
    await callback(id, 409, fields);
  await callback(id, 503);
  for (const fields of [
    { amount: 100 },
    { currency: "USD" },
    { reference: randomUUID() },
    { id: randomUUID() },
  ]) {
    provider("PAID", fields);
    await callback(id, 409);
  }
  assert.equal(one("select count(*) n from ak_licenses").n, 0);
  provider("PAID");
  await callback(id, 204);
  await callback(id, 204);
  assert.equal(
    one("select count(*) n from ak_licenses where order_id=?", id).n,
    1,
  );
  assert.equal(
    one("select sum(delta) n from ak_postings where order_id=?", id).n,
    0,
  );
  assert.equal(
    one("select status from ak_transfers where order_id=?", id).status,
    "queued",
  );
  const second = await post(
    "v1/checkout",
    { ...order, requestKey: randomUUID() },
    cookie,
    202,
  );
  provider("FAILED");
  await callback(second.id, 204, {
    event: "checkout.session.failed",
    status: "FAILED",
    checkoutStatus: undefined,
  });
  assert.equal(
    one("select status from ak_orders where id=?", second.id).status,
    "failed",
  );
  for (const phone of ["0771230008", "0771230009"])
    await post(
      "v1/checkout",
      { ...order, phone, requestKey: randomUUID() },
      cookie,
      502,
    );
  // Previously published listings without a payout destination still sell.
  run("DELETE FROM ak_wallets WHERE member=?", owner);
  const direct = "/l/" + product;
  const guest = "ak_device=" + randomUUID();
  const sale = { ...order, phone: "0771230057", requestKey: randomUUID() };
  assert.match(await get(direct, guest), /Pay with KaCyberPay/);
  run("INSERT INTO ak_runtime VALUES(?, '1')", "hold:vendors:" + owner);
  assert.match(await get(direct, guest), /Checkout is paused/);
  await post("v1/checkout", sale, guest, 400);
  run("DELETE FROM ak_runtime WHERE name=?", "hold:vendors:" + owner);
  run(
    "UPDATE ak_runtime SET setting='required' WHERE name='seller-verification'",
  );
  await post("v1/checkout", sale, guest, 400);
  run(
    "UPDATE ak_runtime SET setting='optional' WHERE name='seller-verification'",
  );
  const noWallet = await post("v1/checkout", sale, guest, 202);
  assert.ok(noWallet.url);
  provider("PAID");
  await callback(noWallet.id, 204);
  await callback(noWallet.id, 204);
  const held = () =>
    one("SELECT * FROM ak_transfers WHERE order_id=?", noWallet.id);
  assert.equal(held().status, "held");
  assert.equal(held().phone, "");
  assert.equal(held().member, owner);
  assert.equal(held().amount, 12000);
  assert.equal(
    one("SELECT count(*) n FROM ak_licenses WHERE order_id=?", noWallet.id).n,
    1,
  );
  assert.match(await get("/wallet", seller), /earnings is on hold/);
  run("UPDATE ak_transfers SET due=0 WHERE order_id=?", noWallet.id);
  const sweep = async () =>
    assert.equal(
      (
        await fetch(base + "/api/v1/reconcile", {
          headers: { authorization: "Bearer " + secret },
        })
      ).status,
      200,
    );
  await sweep();
  assert.equal(held().status, "held");
  run(
    "INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) VALUES(?,'fixture','256771230001','mtn','Creator',1,?)",
    owner,
    now,
  );
  await sweep();
  await sweep();
  assert.equal(held().status, "queued");
  assert.equal(held().phone, "256771230001");
  assert.equal(
    one(
      "SELECT sum(delta) n FROM ak_postings WHERE order_id=? AND account='escrow'",
      noWallet.id,
    ).n,
    0,
  );
  const ticket = await post(
    "events/reserve",
    {
      event,
      type,
      names: ["Guest"],
      phone: order.phone,
      amount: 15000,
      key: randomUUID(),
    },
    buyer,
  );
  assert.ok(ticket.url);
  assert.equal(
    requests().at(-1).successUrl,
    origin + "/events/tickets/" + ticket.id,
  );
  provider("PAID");
  await callback(ticket.id, 204);
  await callback(ticket.id, 204);
  assert.equal(
    one("select count(*) n from ak_passes where booking=?", ticket.id).n,
    1,
  );
  const late = await post(
    "events/reserve",
    {
      event,
      type,
      names: ["Guest"],
      phone: "0771230003",
      amount: 15000,
      key: randomUUID(),
    },
    buyer,
  );
  run("UPDATE ak_bookings SET expires=0 WHERE id=?", late.id);
  await post("v1/resume-checkout", { id: late.id, amount: 15000 }, buyer, 409);
  await callback(late.id, 204);
  assert.equal(
    one("SELECT state FROM ak_bookings WHERE id=?", late.id).state,
    "review",
  );
  assert.equal(
    one("SELECT count(*) n FROM ak_passes WHERE booking=?", late.id).n,
    0,
  );
  const premium = await post(
    "v1/premium",
    {
      action: "subscribe",
      provider: "momo",
      plan: "weekly",
      amount: 15000,
      version: 1,
      product,
      phone: order.phone,
      requestKey: randomUUID(),
    },
    seller,
  );
  assert.ok(premium.url);
  assert.equal(requests().at(-1).successUrl, origin + "/premium");
  assert.equal(
    (await post("v1/premium", { id: premium.id, action: "status" }, seller))
      .status,
    "active",
  );
}
