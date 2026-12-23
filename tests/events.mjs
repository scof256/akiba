import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import jsQR from "jsqr";
import { PDFDocument } from "pdf-lib";
export async function eventTests(
  t,
  { db, base, get, getProps, owner, buyer, signIn, account },
) {
  const time = (n) =>
    new Date(Date.now() + 10800000 + n * 3600000).toISOString().slice(0, 16);
  const info = {
    title: "Kampala Makers Night",
    venue: "The courtyard, Kampala",
    organizer: "AKIBA Creators",
    description: "Meet other makers.",
    contact: "info@example.org",
    starts: time(2),
    ends: time(6),
    capacity: 3,
    types: [
      { name: "Student", price: 0, capacity: 2 },
      { name: "General", price: 10000, capacity: 3 },
    ],
    publish: true,
  };
  const visit = (url, cookie = "") =>
    fetch(base + url, { headers: { cookie }, redirect: "manual" });
  async function call(action, body, cookie = owner, expected = 200) {
    const response = await fetch(base + "/api/events/" + action, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (expected === null) return response;
    const result = await response.json();
    assert.equal(
      response.status,
      expected,
      action + " " + JSON.stringify(result),
    );
    return result;
  }
  const staff = account(),
    door = await signIn("signup", staff),
    other = await signIn("signup", account());
  const flyer = (
    await sharp({
      create: { width: 100, height: 100, channels: 3, background: "orange" },
    })
      .jpeg()
      .toBuffer()
  ).toString("base64");
  const { id } = await call("save", { ...info, flyer, publish: false });
  const path = "/events/" + id;
  const reserve = (type, amount = 0, names = ["Guest One"]) => ({
    key: randomUUID(),
    type,
    amount,
    event: id,
    names,
    phone: "0778888004",
    network: "mtn",
  });
  const status = (id, cookie = buyer) =>
    getProps("/events/tickets/" + id, cookie).then((x) => x.booking);
  const pay = (id, approve = true, cookie = buyer) =>
    call("simulate?id=" + id, { approve }, cookie);
  await t.test(
    "Draft visibility, edits, sales controls and organizer isolation",
    async () => {
      assert.equal((await visit("/events/new")).status, 307);
      await get("/events/new", owner);
      const cover = (await getProps(path + "/edit", owner)).event.cover;
      assert.equal((await visit(cover)).status, 404);
      assert.equal(
        (await visit(cover, owner)).headers.get("content-type"),
        "image/jpeg",
      );
      await call("save", { ...info, id, flyer: "bad" }, owner, 400);
      assert.equal((await visit(path, buyer)).status, 404);
      assert.equal((await visit(path + "/manage", buyer)).status, 404);
      await call("save", { ...info, id }, buyer, 404);
      await call("save", { ...info, id, ends: time(1) }, owner, 400);
      await call("save", { ...info, id, opens: time(1), keepImage: true });
      assert.equal((await visit(cover)).status, 200);
      const tier = (await getProps(path)).event.types[0];
      await call("reserve", reserve(tier.id), buyer, 409);
      await call("save", { ...info, id });
      assert.equal((await visit(cover)).status, 404);
      await call("manage", { id, action: "pause" });
      await call("reserve", reserve(tier.id), buyer, 409);
      await call("manage", { id, action: "publish" });
      assert.match(
        await get("/events?filter=week&q=Makers"),
        /Kampala Makers Night/,
      );
      assert.match(await get("/events?filter=free"), /Kampala Makers Night/);
      assert.doesNotMatch(
        await get("/events?q=unknown"),
        /Kampala Makers Night/,
      );
      await get("/events/manage", owner);
    },
  );
  const [student, paid] = (await getProps(path)).event.types;
  let receipt;
  await t.test(
    "Paid reservation, callback replay, QR decoding, PDF and payout hold",
    async () => {
      const body = reserve(paid.id, 20000, ["Nina K.", "Alex S."]);
      await call("reserve", body, "", 401);
      await call("reserve", { ...body, amount: 1 }, buyer, 409);
      const { id: sale } = await call("reserve", body, buyer);
      assert.equal((await call("reserve", body, buyer)).id, sale);
      assert.equal((await status(sale)).passes.length, 0);
      assert.equal(
        (await visit("/api/events/pdf?id=" + sale, buyer)).status,
        404,
      );
      await call("save", { ...info, id }, owner, 409);
      await call("reserve", reserve(student.id, 0, ["A", "B"]), other, 409);
      await call("simulate?id=" + sale, { approve: true }, other, 404);
      await Promise.all([pay(sale), pay(sale)]);
      receipt = await status(sale);
      assert.equal(receipt.status, "confirmed");
      assert.equal(Number(receipt.expires) - Number(receipt.created), 900000);
      assert.equal(receipt.passes.length, 2);
      assert.notEqual(receipt.passes[0].code, receipt.passes[1].code);
      assert.equal((await visit("/events/tickets/" + sale, other)).status, 404);
      const pass = receipt.passes[0];
      const url = "/api/events/qr?id=" + sale + "&pass=" + pass.id;
      assert.equal((await visit(url, owner)).status, 404);
      const qr = await visit(url, buyer);
      assert.match(qr.headers.get("cache-control"), /no-store/);
      const { data, info: meta } = await sharp(
        Buffer.from(await qr.arrayBuffer()),
      )
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(
        jsQR(new Uint8ClampedArray(data), meta.width, meta.height).data,
        pass.code,
      );
      const pdf = await visit("/api/events/pdf?id=" + sale, buyer);
      assert.equal(
        (await PDFDocument.load(await pdf.arrayBuffer())).getPageCount(),
        2,
      );
      const [transfer] = (await getProps("/wallet", owner)).transfers.filter(
        (x) => x.order_id === sale,
      );
      assert.equal(transfer.status, "held");
      assert.equal(transfer.amount, 18000);
      assert.equal((await getProps(path)).event.remaining, 1);
      await get("/events/tickets", buyer);
    },
  );
  await t.test(
    "Race for last seat, checked-in tickets, revoking staff and CSV export",
    async () => {
      const results = await Promise.all(
        [door, other].map((c) =>
          call("reserve", reserve(student.id, 0, ["=guest"]), c, null),
        ),
      );
      assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
      assert.equal((await getProps(path)).event.remaining, 0);
      const scan = { id, code: receipt.passes[0].code };
      await call("checkin", scan, buyer, 404);
      const invitation = { id, action: "staff", email: staff.email };
      await call("manage", invitation);
      await get(path + "/door", door);
      await call("checkin", { id, code: "0".repeat(32) }, door, 404);
      const scans = await Promise.all(
        [door, owner].map((c) => call("checkin", scan, c, null)),
      );
      assert.deepEqual(scans.map((x) => x.status).sort(), [200, 409]);
      const report = await getProps(path + "/manage", owner);
      assert.deepEqual(report.stats, { sold: 3, admitted: 1 });
      assert.ok(!JSON.stringify(report).includes(scan.code));
      const csv = "/api/events/attendees?id=" + id;
      assert.equal((await visit(csv, door)).status, 404);
      assert.match(await get(csv, owner), /'=guest/);
      await call("manage", { ...invitation, action: "remove" });
      await call("checkin", { id, code: receipt.passes[1].code }, door, 404);
      await call("cancel", { event: id, action: "cancelEvent" }, owner, 409);
      await call(
        "cancel",
        { event: id, action: "cancelOrder", booking: receipt.booking },
        owner,
        409,
      );
    },
  );
  await t.test(
    "Recording and slides are only released to confirmed buyers after the event",
    async () => {
      const resource = "https://example.org/replay";
      const replay = (cookie) =>
        fetch(base + "/api/v1/replay", {
          method: "POST",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify({
            event: id,
            recording: resource,
            slides: "https://example.org/deck",
          }),
        });
      assert.equal((await replay(other)).status, 403);
      assert.equal((await replay(owner)).status, 200);
      assert.equal((await status(receipt.booking)).replay, undefined);
      const original = db
        .prepare("SELECT starts,ends,opens,closes FROM ak_events WHERE id=?")
        .get(id);
      db.prepare(
        "UPDATE ak_events SET starts=?,ends=?,opens=?,closes=? WHERE id=?",
      ).run(
        Date.now() - 60000,
        Date.now() - 1,
        Date.now() - 120000,
        Date.now() - 2000,
        id,
      );
      assert.equal((await status(receipt.booking)).replay.recording, resource);
      assert.ok(!(await get(path)).includes(resource));
      db.prepare(
        "UPDATE ak_events SET starts=?,ends=?,opens=?,closes=? WHERE id=?",
      ).run(
        original.starts,
        original.ends,
        original.opens,
        original.closes,
        id,
      );
    },
  );
  await t.test(
    "Cancellation during checkout returns a later payment without a ticket or payout",
    async () => {
      const { id: event } = await call("save", {
        ...info,
        title: "Summer workshop",
      });
      const { types } = (await getProps("/events/" + event)).event;
      await call(
        "reserve",
        { ...reserve(types[0].id, 0, ["A", "B"]), event },
        other,
      );
      const available = async () =>
        (await getProps("/events?q=Summer")).rows[0];
      assert.equal((await available()).price, 10000);
      const { id: pending } = await call(
        "reserve",
        { ...reserve(types[1].id, 10000), phone: "0775555123", event },
        buyer,
      );
      assert.equal((await available()).remaining, 0);
      await call("cancel", { event, action: "cancelEvent" });
      assert.equal((await status(pending)).status, "cancelled");
      await pay(pending);
      const after = await status(pending);
      assert.equal(after.status, "refunded");
      assert.equal(after.passes.length, 0);
      assert.equal(
        db
          .prepare("SELECT count(*) AS n FROM ak_transfers WHERE order_id=?")
          .get(pending).n,
        0,
      );
    },
  );
  await t.test(
    "Expired holds, late settlement, cancellation and refund ledger",
    async () => {
      const { id: event } = await call("save", {
        ...info,
        capacity: 1,
        types: [{ ...info.types[1], capacity: 1 }],
      });
      const type = (await getProps("/events/" + event)).event.types[0].id;
      const data = () => ({
        ...reserve(type, 10000),
        event,
        phone: "0751237799",
      });
      const { id: decline } = await call("reserve", data(), buyer);
      await pay(decline, false);
      assert.equal((await status(decline)).status, "failed");
      const { id: late } = await call("reserve", data(), buyer);
      db.prepare("UPDATE ak_bookings SET expires=1 WHERE id=?").run(late);
      const { id: fresh } = await call("reserve", data(), other);
      await pay(late);
      assert.equal((await status(late)).status, "refunded");
      assert.equal((await status(late)).passes.length, 0);
      await pay(fresh, true, other);
      const [ticket] = (await status(fresh, other)).passes;
      await call("checkin", { id, code: ticket.code }, owner, 404);
      await call("cancel", { event, action: "cancelEvent" }, other, 404);
      await call("cancel", { event, action: "cancelEvent" });
      assert.equal((await status(fresh, other)).status, "refunded");
      assert.equal(
        (await visit("/api/events/pdf?id=" + fresh, other)).status,
        404,
      );
      assert.equal(
        db
          .prepare("SELECT status FROM ak_transfers WHERE order_id=?")
          .get(fresh).status,
        "cancelled",
      );
      await call("reserve", data(), buyer, 409);
      assert.equal(
        db
          .prepare(
            "SELECT account FROM ak_postings WHERE order_id IN (?,?) GROUP BY account HAVING sum(delta)<>0",
          )
          .all(fresh, late).length,
        0,
      );
    },
  );
}

export async function gatewayEventTests(base, secret, run) {
  const props = async (url, cookie = "") => {
    const res = await fetch(base + url, { headers: { cookie } });
    const html = await res.text();
    assert.equal(res.status, 200, url);
    return JSON.parse(
      html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)[1],
    ).props.pageProps;
  };
  async function session(email, next = "/events/manage") {
    const res = await fetch(base + "/signup?next=" + encodeURIComponent(next), {
      redirect: "manual",
    });
    const params = new URL(res.headers.get("location")).searchParams;
    const code = Buffer.from(
      JSON.stringify({ email, challenge: params.get("code_challenge") }),
    ).toString("base64url");
    const redirect = await fetch(
      base +
        "/api/auth/callback?" +
        new URLSearchParams({ code, state: params.get("state") }),
      {
        redirect: "manual",
        headers: { cookie: res.headers.get("set-cookie").split(";")[0] },
      },
    );
    assert.equal(redirect.headers.get("location"), next);
    return redirect.headers
      .getSetCookie()
      .find((c) => c.startsWith("session="))
      .split(";")[0];
  }
  async function api(cookie, action, body) {
    const response = await fetch(base + "/api/events/" + action, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, 200, action + " " + JSON.stringify(data));
    return data;
  }
  const jobs = async () => {
    const r = await fetch(base + "/api/events/jobs", {
      headers: { authorization: "Bearer " + secret },
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  assert.equal((await fetch(base + "/api/events/jobs")).status, 401);
  const owner = await session("eventowner@example.org");
  await run(
    "INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) SELECT id,'events','256771230222','mtn','Abel',1,0 FROM members WHERE email='eventowner@example.org' ON CONFLICT DO NOTHING",
  );
  const time = (n) =>
    new Date(Date.now() + 10800000 + n * 3600000).toISOString().slice(0, 16);
  const info = {
    title: "Maker weekend",
    venue: "Kampala",
    organizer: "Abel",
    contact: "info@example.org",
    description: "Crafts",
    starts: time(1),
    ends: time(6),
    capacity: 3,
    types: [{ name: "General", price: 8000, capacity: 3 }],
    publish: true,
  };
  const { id } = await api(owner, "save", info);
  const path = "/events/" + id;
  await props("/events?filter=week");
  await props("/events/manage", owner);
  const type = (await props(path)).event.types[0].id;
  const receipts = [];
  for (const last of [7, 8, 9]) {
    const buyer = await session("event" + last + "@example.org", path);
    const { id: booking } = await api(buyer, "reserve", {
      event: id,
      type,
      amount: 8000,
      names: ["Test guest"],
      key: randomUUID(),
      phone: "077555001" + last,
      network: "mtn",
    });
    receipts.push({ buyer, booking });
  }
  await jobs();
  const read = async () =>
    Promise.all(
      receipts.map(
        async ({ buyer, booking }) =>
          (await props("/events/tickets/" + booking, buyer)).booking.status,
      ),
    );
  assert.deepEqual(await read(), ["confirmed", "confirmed", "confirmed"]);
  assert.equal((await props(path + "/manage", owner)).gross, 24000);
  await api(owner, "cancel", {
    action: "cancelOrder",
    event: id,
    booking: receipts[0].booking,
  });
  assert.deepEqual(await read(), ["refunded", "confirmed", "confirmed"]);
  await api(owner, "cancel", { action: "cancelEvent", event: id });
  assert.deepEqual(await read(), ["refunded", "refunding", "review"]);
  await run("UPDATE ak_bookings SET attempted=0 WHERE state='refunding'");
  const report = await jobs();
  assert.equal(Number(report.backlog.review), 1);
  assert.deepEqual(await read(), ["refunded", "refunded", "review"]);
  const reviewer = await session("review@example.org");
  const [failed] = (await props("/review", reviewer)).refunds;
  assert.equal(failed.id, receipts[2].booking);
  const retry = (cookie) =>
    fetch(base + "/api/v1/review", {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        subject: failed.refund_id,
        action: "retryRefund",
        reason: "Verified test failure",
      }),
    });
  assert.equal((await retry(owner)).status, 403);
  assert.equal((await retry(reviewer)).status, 200);
  assert.equal((await retry(reviewer)).status, 409);
  await jobs();
  assert.deepEqual(await read(), ["refunded", "refunded", "refunded"]);
  // Race the last place and then scan it twice from separate clients.
  const free = (
    await api(owner, "save", {
      ...info,
      capacity: 1,
      types: [{ name: "Guest", price: 0, capacity: 1 }],
    })
  ).id;
  const tier = (await props("/events/" + free)).event.types[0].id;
  const post = (action, body, cookie) =>
    fetch(base + "/api/events/" + action, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const race = await Promise.all(
    receipts.map(({ buyer }) =>
      post(
        "reserve",
        {
          key: randomUUID(),
          event: free,
          type: tier,
          amount: 0,
          names: ["Visitor"],
        },
        buyer,
      ),
    ),
  );
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409]);
  const winner = race.findIndex((r) => r.ok);
  const { id: reservation } = await race[winner].json();
  assert.equal(Number((await jobs()).backlog.emails), 0);
  const [pass] = (
    await props("/events/tickets/" + reservation, receipts[winner].buyer)
  ).booking.passes;
  const scan = () => post("checkin", { id: free, code: pass.code }, owner);
  assert.deepEqual(
    (await Promise.all([scan(), scan()])).map((r) => r.status).sort(),
    [200, 409],
  );
  const next = (await api(owner, "save", info)).id;
  const paid = (await props("/events/" + next)).event.types[0].id;
  await api(receipts[0].buyer, "reserve", {
    event: next,
    type: paid,
    names: ["Attendee"],
    key: randomUUID(),
    amount: 8000,
    phone: "0775550011",
    network: "mtn",
  });
  await jobs();
  const transfer = async () =>
    (
      await run(
        "SELECT status FROM ak_transfers WHERE status<>'cancelled' AND order_id IN (SELECT id FROM ak_bookings)",
      )
    )[0];
  assert.equal((await transfer()).status, "held");
  await run(
    "UPDATE ak_transfers SET due=0 WHERE status='held' AND order_id IN (SELECT id FROM ak_bookings)",
  );
  await jobs();
  assert.equal((await transfer()).status, "queued");
  assert.equal(
    (
      await run(
        "SELECT event FROM ak_postings GROUP BY event HAVING sum(delta)<>0",
      )
    ).length,
    0,
  );
}
