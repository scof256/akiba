import jsQR from "jsqr";
import { inflateSync } from "node:zlib";
import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { starter, words, validateDraft } from "../lib/starter.mjs";
import { discount, commission, week } from "../lib/commerce.mjs";
import { signed } from "../lib/signature.mjs";
export async function coreTests(
  t,
  { base, get, getProps, post, db, owner, buyer, signIn },
) {
  const api = async (route, data, cookie = owner, expected = 200) => {
    const r = await fetch(base + "/api/v1/" + route, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    const body = await r.json();
    assert.equal(r.status, expected, JSON.stringify(body));
    return body;
  };
  await t.test(
    "Drafts in English and Luganda, exact copy length and offline limits",
    async () => {
      for (const language of ["en", "lg"]) {
        for (let i = 1; i <= 10; i++)
          assert.equal(
            words(starter("Kampala ".repeat(i), language).copy),
            150,
          );
        const prompt =
          language === "en" ? "Small gardens" : "Okulima ennyaanya";
        const start = Date.now(),
          draft = await api("builder", { prompt, language });
        assert.ok(Date.now() - start < 30000);
        assert.equal(words(draft.copy), 150);
        assert.equal(draft.lessons.length, 10);
        assert.equal(draft.titles.length, 3);
        assert.equal(validateDraft({ ...draft, usd: 15 }, draft).source, "AI");
        assert.ok(draft.ugx > draft.usd);
      }
      await api("builder", { prompt: "test", language: "en" }, "", 401);
    },
  );
  await t.test("Promos, fees, and signed notification integrity", () => {
    assert.equal(discount(15000, "akiba20"), 12000);
    assert.equal(discount(15000, "SUMMIT50"), 7500);
    assert.throws(() => discount(1000, "toString"));
    assert.equal(commission(1000, "marketplace"), 200);
    for (const channel of ["ticket", "direct"])
      assert.equal(commission(1000, channel), 100);
    const body = "{}",
      secret = randomUUID(),
      sig = createHmac("sha256", secret).update(body).digest("hex");
    assert.ok(signed(body, sig, secret));
    assert.ok(!signed(body + " ", sig, secret));
    assert.ok(!signed(body, sig + "xx", secret));
  });
  await t.test(
    "Course purchase, health notice, server grading, certificate and refund",
    async () => {
      const product = {
        title: "Health basics",
        price: "60",
        kind: "course",
        published: "on",
        body: "Materials",
        description: "First steps",
      };
      const course = JSON.stringify(
        Array.from({ length: 10 }, (_, i) => ({
          title: "Lesson " + i,
          pdf: "https://example.org/a.pdf",
          audio: "https://example.org/a.mp3",
          video: "https://example.org/a.mp4",
          question: "Question " + i,
          choices: ["First", "Second", "Third"],
          correct: 1,
        })),
      );
      await post("save", product, owner, 400);
      await post("save", { ...product, course }, owner);
      const { id } = db
        .prepare("SELECT id FROM products WHERE title=?")
        .get(product.title);
      assert.match(await get("/l/" + id), /not a medical diagnosis/);
      const path = "/learn/" + id;
      assert.equal((await fetch(base + path)).status, 404);
      await api("grade", { id }, owner, 403);
      await post("buy", { id, code: "SUMMIT50", ref: "discover" }, buyer);
      assert.deepEqual(
        {
          ...db
            .prepare("SELECT amount,fee FROM receipts WHERE product=?")
            .get(id),
        },
        { amount: 3000, fee: 600 },
      );
      const props = await getProps(path, buyer);
      assert.equal(props.lessons.length, 10);
      assert.ok(!("correct" in props.lessons[0]));
      const grade = (n) =>
        api(
          "grade",
          {
            name: "Jo Example",
            id,
            answers: Array.from({ length: 10 }, (_, i) => (i < n ? 1 : 0)),
          },
          buyer,
        );
      assert.deepEqual(await grade(6), { score: 60 });
      const [r, s] = await Promise.all([grade(7), grade(7)]);
      assert.equal(s.code, r.code);
      assert.equal(r.score, 70);
      assert.ok(r.code);
      const url = "/verify/" + r.code;
      assert.match(await get(url), /Jo Example/);
      const pdf = await fetch(base + "/api/certificate?code=" + r.code);
      const doc = await PDFDocument.load(await pdf.arrayBuffer());
      assert.equal(doc.getPageCount(), 1);
      const verification = "https://akiba.agents256.com" + url;
      assert.equal(doc.getSubject(), verification);
      const image = doc.context
        .enumerateIndirectObjects()
        .map(([, o]) => o)
        .find((o) => o.dict?.toString().includes("/Subtype /Image"));
      const rgb = inflateSync(image.contents),
        rgba = new Uint8ClampedArray(480 * 480 * 4);
      for (let i = 0; i < 480 * 480; i++) {
        rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
        rgba[4 * i + 3] = 255;
      }
      assert.equal(jsQR(rgba, 480, 480).data, verification);
      db.prepare("UPDATE receipts SET state='refunded' WHERE product=?").run(
        id,
      );
      assert.equal((await fetch(base + url)).status, 404);
      await api("grade", { id }, buyer, 403);
    },
  );
  await t.test(
    "Seven-day escrow, KYC, payout race, review and settlement",
    async () => {
      const reviewer = await signIn("login", { email: "review@example.org" });
      const user = db
        .prepare("SELECT member FROM ak_wallets WHERE handle='kintu'")
        .get().member;
      db.prepare(
        "UPDATE ak_licenses SET revoked=0 WHERE order_id IN (SELECT id FROM ak_orders WHERE owner=? AND stage='full')",
      ).run(user);
      db.prepare(
        "UPDATE ak_sale_terms SET rate=1000 WHERE channel='marketplace'",
      ).run();
      db.prepare("UPDATE ak_transfers SET due=? WHERE member=?").run(
        Date.now() + week,
        user,
      );
      const state = () => getProps("/earnings", owner);
      const pending = await state();
      assert.ok(pending.pending_usd >= 1200);
      assert.equal(pending.available_usd, 0);
      const payout = () => ({
        id: randomUUID(),
        action: "withdraw",
        method: "momo",
        destination: "0775550000",
        amount: "10",
      });
      await api("trust", payout(), owner, 403);
      await api("trust", { action: "submit", evidence: "CASE-122" });
      const identity = (await getProps("/earnings", reviewer)).identities.find(
        (r) => r.member === user,
      );
      const verify = {
        action: "identity",
        state: "verified",
        id: user,
        updated: identity.updated,
        kacita: true,
      };
      await api("trust", verify, owner, 403);
      await api("trust", verify, reviewer);
      await api("trust", payout(), owner, 409);
      db.prepare("UPDATE ak_transfers SET due=0 WHERE member=?").run(user);
      assert.equal((await state()).available_usd, pending.pending_usd);
      await api("trust", { ...payout(), method: "bank" }, owner, 400);
      await api("trust", { ...payout(), amount: "9.99" }, owner, 400);
      const race = await Promise.all(
        [payout(), payout()].map((data) =>
          fetch(base + "/api/v1/trust", {
            method: "POST",
            headers: { cookie: owner, "Content-Type": "application/json" },
            body: JSON.stringify({
              ...data,
              amount: (pending.pending_usd / 100).toFixed(2),
            }),
          }),
        ),
      );
      assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
      const { id } = (await getProps("/earnings", reviewer)).queue[0];
      await api("trust", { id, action: "approved" }, owner, 403);
      await api("trust", { id, action: "approved" }, reviewer);
      await api("trust", { id, action: "approved" }, reviewer, 409);
      await api(
        "trust",
        { id, action: "paid", reference: "TX-012345" },
        reviewer,
      );
      assert.equal((await state()).available_usd, 0);
    },
  );
}
