// Test process only. Never send requests to the merchant or payment gateway.
const { randomUUID } = require("node:crypto");
const { readFileSync, appendFileSync } = require("node:fs");
const original = globalThis.fetch;
const sessions = new Map();
globalThis.fetch = async (input, options) => {
  const url = new URL(input.url || input);
  if (!/kacyber|pawapay/.test(url.hostname)) return original(input, options);
  const req = new Request(input, options);
  const path = "/api/v1/checkout/sessions";
  const live = process.env.KACYBER_ENV === "live";
  const card = "/api/v1/cards/collections";
  const momo = "/api/v1/momo/collections";
  if (
    url.origin !==
    (live ? "https://kacyberpay.com" : "https://sandbox.kacyber.africa")
  )
    throw Error("Wrong gateway");
  if (url.pathname.startsWith(card)) {
    if (
      req.headers.get("authorization") !== "Bearer test-only-credential" ||
      req.headers.has("x-api-key")
    )
      throw Error("Card auth");
    if (req.method === "POST" && url.pathname === card) {
      const order = await req.json();
      if (req.headers.get("idempotency-key") !== order.reference)
        throw Error("Card key");
      appendFileSync(
        process.env.SQLITE_FILE + ".log",
        JSON.stringify(order) + "\n",
      );
      const id = randomUUID();
      const data = {
        id,
        reference: order.reference,
        amount: order.amount,
        currency: order.currency,
        status: "PENDING",
        paymentUrl: "https://kacyberpay.com/checkout/" + id,
      };
      sessions.set(id, data);
      if (order.customer.phone.endsWith("099"))
        data.paymentUrl = "https://kacyberpay.com.example.org/checkout/" + id;
      return Response.json(data);
    }
  } else if (
    req.headers.get("x-app-id") !== "test-app" ||
    req.headers.get("x-api-key") !== "test-only-credential"
  )
    throw Error("Wrong authorization");
  if (url.pathname === "/api/v1/transactions/status" && req.method === "GET") {
    const reference = url.searchParams.get("reference");
    const collection = sessions.get(reference);
    if (!collection?.externalReferenceID)
      return new Response(null, { status: 404 });
    return Response.json({
      success: "true",
      reference,
      transactionType: "mobile_collection",
      Currency: collection.Currency,
      amount: String(collection.amount),
      msisdn: "+256****" + collection.msisdn.slice(-4),
      network: collection.network,
      ...JSON.parse(readFileSync(process.env.SQLITE_FILE + ".mobile", "utf8")),
    });
  }
  if (url.pathname === momo && req.method === "POST") {
    const order = await req.json();
    appendFileSync(
      process.env.SQLITE_FILE + ".log",
      JSON.stringify(order) + "\n",
    );
    if (order.msisdn.endsWith("098"))
      return Response.json({ errorCode: "KC03" }, { status: 422 });
    const kacyberReference = "KUG" + randomUUID();
    sessions.set(kacyberReference, order);
    return Response.json(
      {
        success: "true",
        status: "pending",
        kacyberReference,
      },
      { status: 202 },
    );
  }
  if (req.method === "POST" && url.pathname === path) {
    const order = await req.json();
    if (req.headers.get("Idempotency-Key") !== order.reference)
      throw Error("Wrong checkout key");
    appendFileSync(
      process.env.SQLITE_FILE + ".log",
      JSON.stringify(order) + "\n",
    );
    const id = randomUUID();
    const data = {
      id,
      amount: order.amount,
      currency: order.currency,
      status: "OPEN",
      url: "https://kacyberpay.com/pay/cs_" + id,
    };
    sessions.set(id, { ...data, reference: order.reference });
    if (order.customer.phone.endsWith("008"))
      return Response.json({ error: "declined" }, { status: 422 });
    if (order.customer.phone.endsWith("009"))
      data.url = "https://kacyberpay.com.example.org/pay/cs_fake";
    return Response.json(data);
  }
  if (req.method !== "GET") throw Error("Unexpected method");
  const row = sessions.get(
    url.pathname.slice(url.pathname.lastIndexOf("/") + 1),
  );
  if (!row) return new Response(null, { status: 404 });
  return Response.json({
    ...row,
    ...JSON.parse(readFileSync(process.env.SQLITE_FILE + ".status", "utf8")),
  });
};
