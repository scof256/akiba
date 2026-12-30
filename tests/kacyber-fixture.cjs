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
  if (
    url.origin !== "https://sandbox.kacyber.africa" ||
    !url.pathname.startsWith(path) ||
    req.headers.get("x-app-id") !== "test-app" ||
    req.headers.get("x-api-key") !== "test-only-credential"
  )
    throw Error("Wrong gateway or authorization");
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
  const row = sessions.get(url.pathname.slice(path.length + 1));
  if (!row) return new Response(null, { status: 404 });
  return Response.json({
    ...row,
    ...JSON.parse(readFileSync(process.env.SQLITE_FILE + ".status", "utf8")),
  });
};
