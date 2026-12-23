// Loaded only into an isolated Next test process.
const orders = new Map();
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init),
    u = new URL(req.url);
  if (u.origin !== "https://cybqa.pesapal.com")
    throw Error("Unexpected external request");
  if (u.pathname.endsWith("/Auth/RequestToken")) {
    const { consumer_key, consumer_secret } = await req.json();
    if (consumer_key !== "fixture" || consumer_secret !== "mock")
      throw Error("Unexpected credentials");
    return Response.json({ token: "sandbox" });
  }
  if (req.headers.get("authorization") !== "Bearer sandbox")
    throw Error("Token missing");
  if (u.pathname.endsWith("/Transactions/SubmitOrderRequest")) {
    const data = await req.json();
    if (
      data.callback_url !== "https://example.org/api/pesapal/return" ||
      data.notification_id !== "fixture" ||
      !data.amount
    )
      throw Error("Invalid order");
    const tracking = crypto.randomUUID();
    orders.set(tracking, data);
    return Response.json({
      order_tracking_id: tracking,
      merchant_reference: data.id,
      redirect_url: "https://cybqa.pesapal.com/pay/" + tracking,
    });
  }
  if (u.pathname.endsWith("/Transactions/GetTransactionStatus")) {
    const data = orders.get(u.searchParams.get("orderTrackingId"));
    return Response.json({
      status_code: 1,
      currency: data.currency,
      amount:
        data.amount +
        (data.billing_address.phone_number?.endsWith("9") ? 1 : 0),
      merchant_reference: data.id,
      confirmation_code: "TEST",
    });
  }
  throw Error("Unexpected endpoint");
};
