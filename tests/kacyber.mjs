import { PDFDocument } from "pdf-lib";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

export async function kacyberTest(
  t,
  { base, dir, signIn, secret, account, get },
  sandbox = false,
  onlineOnly = false,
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
  const cookie = "ak_device=" + randomUUID() + "; cart=guest-" + randomUUID();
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
  const admin = await signIn("login", { email: "review@example.org" });
  const settings = await get("/admin/settings", admin);
  assert.match(settings, sandbox ? /Sandbox/ : /Live configuration/);
  assert.doesNotMatch(settings, /test-only-credential|test-app/);
  assert.ok(!settings.includes(secret));
  if (onlineOnly) run("DELETE FROM ak_wallets WHERE member=?", owner);
  const productPage = await get("/l/" + product, cookie);
  assert.match(productPage, /Buy now/);
  assert.match(productPage, /Add to cart/);
  const listing = "/checkout?id=" + product + "&tier=Basic";
  const html = await get(listing, cookie);
  assert.match(html, /Order summary/);
  assert.match(html, /Name<input[^>]*name="name"/);
  assert.doesNotMatch(html, /name on your license/i);
  assert.match(html, /KaCyberPay/);
  assert.doesNotMatch(html, /test-only-credential|name="network"/);
  assert.match(html, /MTN Mobile Money/);
  assert.match(html, /Airtel Money/);
  assert.match(html, /Visa or Mastercard/);
  assert.match(html, /Debit card/);
  assert.doesNotMatch(
    html,
    /card or wallet|value="hosted"|Link a wallet to receive/,
  );
  assert.doesNotMatch(html, /confirmOwnPurchase/);
  const own = await get(listing, seller);
  assert.match(own, /name="confirmOwnPurchase"/);
  assert.match(own, /name="phone"/);
  assert.match(own, /Debit card/);
  assert.match(own, sandbox ? /No real money moves/ : /deducts UGX 3,000/);
  assert.doesNotMatch(own, /Buyer checkout preview|Link a wallet/);
  assert.doesNotMatch(await get(listing, buyer), /confirmOwnPurchase/);
  if (onlineOnly) {
    assert.match(own, /MTN Mobile Money or Airtel Money/);
    await post("v1/checkout", { ...order, method: "hosted_card" }, seller, 400);
    await post("v1/checkout", { ...order, method: "wallet" }, cookie, 400);
    await post("v1/checkout", { ...order, method: "card" }, cookie, 400);
    const cart = async (action, fields, expected = 200) => {
      const response = await fetch(base + "/api/" + action, {
        method: "POST",
        headers: {
          cookie,
          "X-Akiba-Cart": "1",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: product, variant: "Basic", ...fields }),
      });
      assert.equal(response.status, expected, await response.clone().text());
      if (expected === 200)
        assert.equal((await response.json()).destination, "/checkout");
    };
    await cart("add", { variant: "Nonexistent" }, 400);
    await cart("add", { qty: "2" }, 400);
    await cart("add", {});
    await cart("add", {});
    await cart("quantity", { qty: "3" }, 400);
    assert.equal(
      JSON.parse(await get("/cart_items_count", cookie)).cart_items_count,
      1,
    );
    assert.match(await get("/checkout", cookie), /UGX 15,000/);
    assert.doesNotMatch(await get("/checkout", buyer), /Study guide/);
    // A mixed cart must never send UGX prices to the dollar payment path.
    const usd = randomUUID();
    run(
      "INSERT INTO products VALUES(?,?,'Sketchbook','Download',1250,'File',1,?)",
      usd,
      owner,
      now,
    );
    await cart("add", { id: usd, variant: "" });
    const mixed = await get("/checkout", cookie);
    assert.match(mixed, /UGX 15,000/);
    assert.match(mixed, /\$12\.50/);
    await cart("remove", { id: usd, variant: "" });
    await cart("remove", {});
    assert.match(await get("/checkout", cookie), /Your cart is empty/);
    for (const [method, expected] of [
      ["hosted_momo", "MOBILEMONEY"],
      ["hosted_card", "CARD"],
    ]) {
      assert.ok(html.includes('value="' + method + '"'));
      await cart("add", {});
      const data = { ...order, method, requestKey: randomUUID() };
      const created = await post("v1/checkout", data, cookie, 202);
      assert.match(await get("/checkout", cookie), /Study guide/);
      assert.match(await get(listing, cookie), /Resume KaCyberPay checkout/);
      assert.doesNotMatch(
        await get(listing + "&order=" + created.id, buyer),
        /Resume KaCyberPay checkout/,
      );
      assert.ok(created.url.startsWith("https://kacyberpay.com/pay/"));
      assert.deepEqual(requests().at(-1).allowedMethods, [expected]);
      assert.equal(requests().at(-1).reference, created.id);
      assert.deepEqual(await post("v1/checkout", data, cookie, 202), created);
      await post("v1/checkout", { ...data, method: "hosted" }, cookie, 409);
      assert.equal(
        one("SELECT count(*) n FROM ak_licenses WHERE order_id=?", created.id)
          .n,
        0,
      );
      provider("PAID");
      await callback(created.id, 204);
      await callback(created.id, 204);
      assert.match(await get("/checkout", cookie), /Your cart is empty/);
      assert.match(
        await get(listing + "&order=" + created.id, cookie),
        /Payment received/,
      );
      assert.equal(
        one("SELECT count(*) n FROM ak_licenses WHERE order_id=?", created.id)
          .n,
        1,
      );
      assert.equal(
        one("SELECT status FROM ak_transfers WHERE order_id=?", created.id)
          .status,
        "held",
      );
      provider("OPEN");
    }
    assert.equal(requests().length, 2);
    // A signed-in seller can buy with or without a wallet. Two previous
    // independent sales plus one own purchase must not lift the payout hold.
    run(
      "INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) SELECT id,'promoter','256771230003','mtn','Promoter',1,? FROM members WHERE email=?",
      now,
      buyerAccount.email,
    );
    for (const method of ["hosted_card", "hosted_momo"]) {
      if (method === "hosted_momo")
        run(
          "INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) VALUES(?,'fixture','256771230001','mtn','Creator',0,?)",
          owner,
          now,
        );
      const data = {
        ...order,
        method,
        phone: "0771230001",
        ref: "promoter",
        requestKey: randomUUID(),
        confirmOwnPurchase: "live",
      };
      await post(
        "v1/checkout",
        { ...data, confirmOwnPurchase: "sandbox" },
        seller,
        400,
      );
      await post(
        "v1/checkout",
        data,
        cookie,
        method === "hosted_card" ? 409 : 400,
      );
      const created = await post("v1/checkout", data, seller, 202);
      assert.deepEqual(await post("v1/checkout", data, seller, 202), created);
      const row = one(
        "SELECT buyer,owner,status,affiliate FROM ak_orders WHERE id=?",
        created.id,
      );
      assert.equal(row.buyer, owner);
      assert.equal(row.owner, owner);
      assert.equal(row.affiliate, null);
      assert.equal(row.status, "pending");
      assert.equal(
        one("SELECT count(*) n FROM ak_licenses WHERE order_id=?", created.id)
          .n,
        0,
      );
      provider("PAID");
      await callback(created.id, 204);
      await callback(created.id, 204);
      assert.equal(
        one("SELECT count(*) n FROM ak_licenses WHERE order_id=?", created.id)
          .n,
        1,
      );
      assert.equal(
        one(
          "SELECT sum(delta) fee FROM ak_postings WHERE order_id=? AND account='platform'",
          created.id,
        ).fee,
        3000,
      );
      const transfer = one(
        "SELECT status,amount FROM ak_transfers WHERE order_id=?",
        created.id,
      );
      assert.equal(transfer.status, "held");
      assert.equal(transfer.amount, 12000);
      assert.match(await get("/vault", seller), /View licensed plan/);
      provider("OPEN");
    }
    assert.equal(requests().length, 4);
    const edit = {
      id: product,
      action: "edit",
      title: "Revised guide",
      description: "Updated description",
      prices: [{ tier: "Basic", amount: 20000 }],
    };
    assert.match(
      await get("/products/" + product + "/edit", seller),
      /guide.pdf/,
    );
    await post("v1/manage-product", edit, buyer, 404);
    await post(
      "v1/manage-product",
      { ...edit, prices: [{ tier: "Basic", amount: 500 }] },
      seller,
      400,
    );
    await post("v1/manage-product", edit, seller);
    assert.match(await get(listing, buyer), /Revised guide/);
    assert.equal(
      one("SELECT amount FROM ak_tiers WHERE product=?", product).amount,
      20000,
    );
    assert.equal(
      one("SELECT price FROM products WHERE id=?", product).price,
      20000,
    );
    assert.equal(
      one(
        "SELECT amount FROM ak_orders WHERE product=? AND status='paid'",
        product,
      ).amount,
      15000,
    );
    await post("v1/manage-product", { id: product, action: "delete" }, seller);
    await post("v1/manage-product", edit, seller, 403);
    await post("v1/visibility", { id: product, publish: true }, seller, 403);
    assert.match(await get("/vault", seller), /View licensed plan/);
    assert.equal((await fetch(base + "/l/" + product)).status, 404);
    await post("v1/manage-product", { id: product, action: "restore" }, seller);
    assert.equal((await fetch(base + "/l/" + product)).status, 404);
    await post("v1/visibility", { id: product, publish: true }, seller);
    assert.match(await get(listing, buyer), /UGX 20,000/);
    return;
  }
  const directTests = async () => {
    const enquiry = (status, fields = {}) =>
      writeFileSync(file + ".mobile", JSON.stringify({ status, ...fields }));
    enquiry("pending");
    const status = async (id, identity) =>
      (
        await (
          await fetch(base + "/api/v1/status?id=" + id, {
            headers: { cookie: identity },
          })
        ).json()
      ).status;
    const mobile = async (method, phone, success) => {
      const device = "ak_device=" + randomUUID(),
        data = { ...order, method, phone, requestKey: randomUUID() };
      await post(
        "v1/checkout",
        { ...data, method: method === "airtel" ? "mtn" : "airtel" },
        device,
        400,
      );
      await post("v1/checkout", { ...data, name: "R" }, device, 400);
      const before = requests().length;
      const result = await post("v1/checkout", data, device, 202);
      const id = result.id;
      assert.equal(result.url, undefined);
      assert.equal(result.method, method);
      assert.deepEqual(requests().at(-1), {
        externalReferenceID: id,
        customerName: "Reader",
        narration: "AKIBA order " + id,
        Currency: "UGX",
        amount: 15000,
        msisdn: "256" + phone.slice(1),
        network: method.toUpperCase(),
      });
      assert.equal(await status(id, device), "pending");
      assert.deepEqual(await post("v1/checkout", data, device, 202), result);
      await post("v1/checkout", { ...data, method: "card" }, device, 409);
      assert.equal(requests().length, before + 1);
      const event = {
        event: undefined,
        session_id: undefined,
        reference: undefined,
        checkoutStatus: undefined,
        currency: undefined,
        externalReference: id,
        transactionType: "mobile_collection",
        Currency: "UGX",
        amount: 15000,
        network: method.toUpperCase(),
        msisdn: "256" + phone.slice(1),
        kacyberReference: one(
          "select session_id from ak_kacyber_sessions where order_id=?",
          id,
        ).session_id,
        status: success ? "COMPLETED" : "FAILED",
      };
      await callback(id, 403, event, false);
      await callback(id, 409);
      for (const changes of [
        { msisdn: "256701111111" },
        { Currency: "USD" },
        { network: "CARD" },
        { amount: 1 },
        { kacyberReference: "other" },
      ])
        await callback(id, 409, { ...event, ...changes });
      assert.equal(await status(id, device), "pending");
      await callback(id, 204, event);
      await callback(id, 204, event);
      assert.equal(
        await status(id, device),
        success ? (sandbox ? "test_completed" : "paid") : "failed",
      );
      assert.equal(
        one("select count(*) n from ak_licenses where order_id=?", id).n,
        success && !sandbox ? 1 : 0,
      );
    };
    await mobile("mtn", "0771230050", true);
    await mobile("airtel", "0701230051", true);
    await mobile("airtel", "0751230052", false);
    // A handset collection may settle even if the callback never arrives.
    const pdf = await PDFDocument.create();
    pdf.addPage();
    run(
      "INSERT INTO ak_chunks VALUES('file',0,?)",
      Buffer.from(await pdf.save()).toString("base64"),
    );
    run(
      "INSERT INTO ak_tiers VALUES(?,'Full access','PDF',1500,'file')",
      product,
    );
    for (const [method, phone, identity] of [
      ["airtel", "0751230050", buyer],
      ["mtn", "0771230051", "ak_device=" + randomUUID()],
    ]) {
      const sale = {
        ...order,
        amount: 1500,
        tier: "Full access",
        phone,
        method,
        requestKey: randomUUID(),
      };
      const { id } = await post("v1/checkout", sale, identity, 202);
      const count = requests().length;
      const getOrder = (action, who = identity) =>
        fetch(base + "/api/v1/" + action + "?id=" + id, {
          headers: { cookie: who },
        });
      assert.equal((await getOrder("status", seller)).status, 404);
      assert.equal((await getOrder("file")).status, 403);
      enquiry("pending");
      assert.equal(await status(id, identity), "pending");
      for (const mismatch of [
        { amount: "15000" },
        { reference: "KUG-wrong" },
        { msisdn: "+256****0011" },
        { Currency: "USD" },
        { transactionType: "mobile_payout" },
        { network: "CARD" },
        { success: false },
        { externalReference: randomUUID() },
      ]) {
        enquiry("COMPLETED", mismatch);
        assert.equal((await getOrder("status")).status, 409);
      }
      assert.equal(
        one("select status from ak_orders where id=?", id).status,
        "pending",
      );
      assert.equal((await getOrder("file")).status, 403);
      enquiry("COMPLETED");
      if (method === "mtn") {
        const sweep = await fetch(base + "/api/v1/reconcile", {
          headers: { authorization: "Bearer " + secret },
        });
        assert.equal(sweep.status, 200);
        assert.equal(
          one("select status from ak_orders where id=?", id).status,
          sandbox ? "pending" : "paid",
        );
      }
      const completed = sandbox ? "test_completed" : "paid";
      assert.deepEqual(
        await Promise.all([status(id, identity), status(id, identity)]),
        [completed, completed],
      );
      assert.equal(requests().length, count);
      assert.equal(
        one("select count(*) n from ak_licenses where order_id=?", id).n,
        sandbox ? 0 : 1,
      );
      assert.equal(
        one("select count(*) n from ak_transfers where order_id=?", id).n,
        sandbox ? 0 : 1,
      );
      const fileResponse = await getOrder("file");
      assert.equal(fileResponse.status, sandbox ? 403 : 200);
      assert.equal((await getOrder("file", seller)).status, 404);
      if (!sandbox) {
        const vault = await get("/vault", identity);
        assert.match(vault, /Download PDF/);
        assert.doesNotMatch(vault, /guide\.pdf/i);
        assert.match(
          fileResponse.headers.get("content-disposition"),
          /filename="Study guide\.pdf"/,
        );
        const delivered = await PDFDocument.load(
          await fileResponse.arrayBuffer(),
        );
        assert.equal(delivered.getPageCount(), 1);
        assert.equal(delivered.getAuthor(), "AKIBA");
      }
    }
    enquiry("EXPIRED");
    const declined = await post(
      "v1/checkout",
      { ...order, method: "mtn", requestKey: randomUUID() },
      buyer,
      202,
    );
    assert.equal(await status(declined.id, buyer), "failed");
    assert.equal(
      one("select count(*) n from ak_licenses where order_id=?", declined.id).n,
      0,
    );

    const device = "ak_device=" + randomUUID();
    await post(
      "v1/checkout",
      {
        ...order,
        method: "mtn",
        phone: "0761230098",
        requestKey: randomUUID(),
      },
      device,
      502,
    );
    await post(
      "v1/checkout",
      {
        ...order,
        method: "card",
        phone: "0771230099",
        requestKey: randomUUID(),
      },
      device,
      502,
    );
    const card = {
      ...order,
      method: "card",
      phone: "0701230054",
      requestKey: randomUUID(),
    };
    const result = await post("v1/checkout", card, device, 202);
    const { id } = result;
    assert.match(result.url, /^https:\/\/kacyberpay\.com\/checkout\//);
    assert.equal(
      requests().at(-1).callbackUrl,
      origin + "/api/v1/webhooks/kacyber",
    );
    provider("PENDING");
    assert.deepEqual(await post("v1/checkout", card, device, 202), result);
    await callback(id, 503);
    provider("PAID");
    assert.equal(await status(id, device), "pending");
    provider("SUCCESSFUL", { reference: randomUUID() });
    await callback(id, 409);
    provider("SUCCESSFUL");
    await callback(id, 204);
    await callback(id, 204);
    assert.equal(await status(id, device), sandbox ? "test_completed" : "paid");
    assert.equal(
      one("select count(*) n from ak_licenses where order_id=?", id).n,
      sandbox ? 0 : 1,
    );
    const expired = await post(
      "v1/checkout",
      { ...card, requestKey: randomUUID() },
      device,
      202,
    );
    provider("EXPIRED");
    assert.equal(await status(expired.id, device), "failed");
  };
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
    allowedMethods: ["MOBILEMONEY", "CARD"],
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
  if (sandbox) {
    assert.match(await get("/vault", cookie), /Sandbox payment confirmed/);
    assert.equal(
      (await fetch(base + "/api/v1/file?id=" + id, { headers: { cookie } }))
        .status,
      403,
    );
    await directTests();
    for (const table of [
      "ak_licenses",
      "ak_transfers",
      "ak_postings",
      "ak_passes",
    ])
      assert.equal(one("select count(*) n from " + table).n, 0);
    assert.equal(
      one("select count(*) n from ak_orders where status='paid'").n,
      0,
    );
    return;
  }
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
  assert.match(await get(direct, guest), /Buy now/);
  assert.match(await get(listing, seller), /name="confirmOwnPurchase"/);
  run("UPDATE ak_runtime SET setting='sandbox' WHERE name='mode'");
  assert.match(await get(direct, guest), /UGX checkout is paused across AKIBA/);
  run("UPDATE ak_runtime SET setting='live' WHERE name='mode'");
  run("INSERT INTO ak_runtime VALUES(?, '1')", "hold:products:" + product);
  assert.match(await get(direct, guest), /Checkout is paused for this listing/);
  run("DELETE FROM ak_runtime WHERE name=?", "hold:products:" + product);
  run("INSERT INTO ak_runtime VALUES(?, '1')", "hold:vendors:" + owner);
  assert.match(await get(direct, guest), /Checkout is paused for this listing/);
  assert.doesNotMatch(
    await get(direct, seller),
    /Link wallet to accept payments/,
  );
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
  assert.deepEqual(requests().at(-1).allowedMethods, ["MOBILEMONEY", "CARD"]);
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
  assert.deepEqual(requests().at(-1).allowedMethods, ["MOBILEMONEY", "CARD"]);
  assert.equal(requests().at(-1).successUrl, origin + "/premium");
  assert.equal(
    (await post("v1/premium", { id: premium.id, action: "status" }, seller))
      .status,
    "active",
  );
  await directTests();
}
