import { useState, useRef, useEffect } from "react";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import Workspace from "../components/Workspace";
import { Phone, ResumeCheckout, Mode, useAction } from "../components/Uganda";
import ShareHead from "../components/ShareHead";
import { member, query } from "../lib/db";
import {
  plans,
  methods,
  sellerPlans,
  promotionsReady,
} from "../lib/promotions";
import { paymentMode } from "../lib/ak-config";
import { ugx } from "../lib/market";

export async function getServerSideProps({ req, res, query: q }) {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await member(req);
  if (!user)
    return {
      redirect: { destination: "/login?next=/premium", permanent: false },
    };
  if (!user.canSell)
    return { redirect: { destination: "/account?apply=1", permanent: false } };
  const ready = await promotionsReady();
  const products = await query(
    `SELECT p.id,p.title FROM products p LEFT JOIN details d ON p.id=d.product
    WHERE p.owner=$1 AND p.published=1 AND (nullif(d.category,'') IS NULL OR d.category IN (SELECT path FROM active_categories))
      AND NOT EXISTS(SELECT 1 FROM ak_wallets w WHERE w.member=p.owner AND w.suspended=1)
    ORDER BY p.created DESC`,
    user.id,
  );
  return {
    props: {
      user,
      products,
      offers: await plans(),
      available: ready ? methods() : {},
      mode: paymentMode(),
      current: await sellerPlans(user.id),
      returned: q.return === "success",
      closed: q.payment === "closed",
      now: Date.now(),
    },
  };
}
async function request(body) {
  const r = await fetch("/api/v1/premium", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Check your connection.");
  return data;
}
function Current({ row, mode, now }) {
  const { error, busy, run } = useAction();
  const card = row.provider === "stripe";
  const pending = row.status === "pending";
  const [message, setMessage] = useState("");
  const through = Number(row.paid_until);
  const date = new Date(through).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Kampala",
  });
  async function update(action, approve) {
    run(async () => {
      const result = await request({ id: row.id, action, approve });
      if (result.url) location.assign(result.url);
      else if (result.status === "pending")
        setMessage("Still awaiting confirmation. Please check again shortly.");
      else
        location.replace(
          "/premium" + (result.status === "failed" ? "?payment=closed" : ""),
        );
    });
  }
  useEffect(() => {
    if (card || !pending || mode === "local") return;
    let count = 0,
      stopped = false,
      timer;
    async function poll() {
      try {
        const result = await request({ action: "status", id: row.id });
        if (!stopped && result.status !== "pending")
          return location.replace(
            result.status === "failed" ? "/premium?payment=closed" : "/premium",
          );
      } catch {}
      if (!stopped && ++count < 20) timer = setTimeout(poll, 4000);
    }
    timer = setTimeout(poll, 4000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [card, pending, mode, row.id]);
  return (
    <article className="ug-card ug-stack">
      <h3>{row.title}</h3>
      <b className="ak-plan-line">
        <span>{row.plan}</span>
        {ugx(row.amount)}
      </b>
      {pending ? (
        <>
          <p>
            {card
              ? "Waiting for Stripe to confirm payment."
              : row.network === "kacyber"
                ? "Waiting for KaCyberPay to confirm your payment."
                : "Approve the Mobile Money request on your phone. Never share your PIN."}
          </p>
          <div className="ug-row">
            {card ? (
              <>
                <button
                  disabled={busy}
                  className="ug-link"
                  onClick={() => update("resume")}
                >
                  Resume checkout
                </button>
                <button
                  disabled={busy}
                  className="ug-link"
                  onClick={() => update("cancel")}
                >
                  Cancel checkout
                </button>
              </>
            ) : row.network === "kacyber" ? (
              <ResumeCheckout id={row.id} amount={row.amount} />
            ) : mode === "local" ? (
              [true, false].map((x) => (
                <button
                  disabled={busy}
                  key={String(x)}
                  className="ug-link"
                  onClick={() => update("simulate", x)}
                >
                  Simulate {x ? "approval" : "decline"}
                </button>
              ))
            ) : (
              <button
                disabled={busy}
                className="ug-link"
                onClick={() => update("status")}
              >
                Check payment
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p>
            {!row.published
              ? "Product unpublished. Placement is paused. "
              : through > now
                ? "Sponsored placement active. "
                : "Placement paused while awaiting payment. "}
            {card && row.status === "active" ? "Automatic renewal" : "Ends"}{" "}
            {date}.
          </p>
          {card && row.status === "active" && (
            <button
              className="ug-link"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "Stop automatic renewals at the end of this paid period?",
                  )
                )
                  update("cancel");
              }}
            >
              Stop automatic renewal
            </button>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error}
    </article>
  );
}

export default function Premium({
  user,
  products,
  current,
  offers,
  mode,
  available,
  now,
  returned,
  closed,
}) {
  const choices = products.filter(
    (p) => !current.some((c) => c.product === p.id),
  );
  const [selected, setSelected] = useState(offers[0]?.plan);
  const [provider, setProvider] = useState(available.momo ? "momo" : "stripe");
  const { error, busy, run } = useAction();
  const key = useRef(null);
  const offer = offers.find((o) => o.plan === selected);
  const enabled = (available.momo || available.stripe) && !!offer;
  const card = provider === "stripe";
  function submit(e) {
    e.preventDefault();
    if (!enabled || busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      key.current ??= crypto.randomUUID();
      const result = await request({
        ...data,
        action: "subscribe",
        provider,
        plan: selected,
        amount: offer.amount,
        version: offer.version,
        requestKey: key.current,
      });
      if (result.status === "failed") {
        key.current = null;
        throw Error("Payment declined. Check your details and try again.");
      }
      location.assign(result.url || "/premium");
    });
  }
  return (
    <Workspace area="Vendor" active="premium" user={user}>
      <ShareHead path="/premium" title="Promote a product | AKIBA" />

      <main className="ak-wrap ak-selling ak-premium">
        <a href="/products" className="ug-link">
          <ArrowLeft size={16} /> My products
        </a>
        <h1>Promote a product</h1>
        <p>
          Premium rotates your product through two Sponsored spots on Home and
          in matching Explore results. Sales aren’t guaranteed. Normal
          commission still applies.
        </p>
        {closed && (
          <p role="status">
            Checkout closed without activating a promotion. You can try again
            below.
          </p>
        )}
        {returned &&
          current.some(
            (x) => x.provider === "stripe" && x.status === "pending",
          ) && (
            <p role="status">
              Checking your payment. <a href="/premium">Refresh status</a>
            </p>
          )}
        {!!current.length && (
          <section className="ug-stack">
            <h2>Your subscriptions</h2>
            {current.map((row) => (
              <Current key={row.id} {...{ row, mode, now }} />
            ))}
          </section>
        )}
        {!offers.length ? (
          <div className="ug-card ug-stack">
            <h2>No packages available right now</h2>
            <a className="ug-link" href="/support?topic=Premium">
              Ask about Premium promotions →
            </a>
            <p>Standard listings are free. Commission applies when you sell.</p>
            <a className="ak-cta" href="/create">
              Create a product
            </a>
          </div>
        ) : choices.length > 0 ? (
          <form
            className="ug-card ug-stack"
            onSubmit={submit}
            onChange={() => (key.current = null)}
          >
            <label>
              Published product
              <select required name="product">
                {choices.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="ak-plans">
              <legend>Choose a plan</legend>
              {offers.map(({ plan, amount, name, description }) => (
                <label key={plan}>
                  <input
                    type="radio"
                    name="plan"
                    checked={selected === plan}
                    value={plan}
                    onChange={() => setSelected(plan)}
                  />
                  <span>
                    {name}
                    <small className="ak-period">{plan}</small>
                  </span>
                  <strong>{ugx(amount)}</strong>
                  {description && (
                    <small className="ak-plan-description">{description}</small>
                  )}
                </label>
              ))}
            </fieldset>
            {enabled ? (
              <>
                <label>
                  Payment method
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value)}
                  >
                    {available.momo && (
                      <option value="momo">
                        {available.hosted
                          ? "Mobile Money or debit card"
                          : "Mobile Money"}{" "}
                        · Pay once
                      </option>
                    )}
                    {available.stripe && (
                      <option value="stripe">Card · Automatic renewal</option>
                    )}
                  </select>
                </label>
                {!card && (
                  <>
                    <Mode mode={mode} />
                    <Phone hosted={available.hosted} />
                  </>
                )}
                {card ? (
                  <p>
                    You’ll be charged {ugx(offer.amount)} {selected} until you
                    cancel, even if you unpublish the product. Stop renewal here
                    at any time.
                  </p>
                ) : (
                  <p>
                    One payment covers one{" "}
                    {selected === "weekly"
                      ? "week"
                      : selected === "monthly"
                        ? "month"
                        : "year"}
                    . Renew manually when it ends.
                  </p>
                )}
                {error}
                <button type="submit" className="ak-cta" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : card
                      ? "Continue to Stripe"
                      : "Pay " +
                        ugx(offer.amount) +
                        (available.hosted ? " with KaCyberPay" : "")}
                </button>
              </>
            ) : (
              <p role="status">
                Premium billing is currently offline. Standard selling remains
                available.{" "}
                <a href="/support?topic=Premium" className="ug-link">
                  Ask about promotions →
                </a>
              </p>
            )}
          </form>
        ) : (
          <div className="ug-card ug-stack">
            <CheckCircle2 color="#096343" />
            <h2>
              {products.length
                ? "All eligible products have a plan or pending payment."
                : "Publish a product first"}
            </h2>
            <p>Standard listings are free. Commission applies when you sell.</p>
            <a href="/sell">Compare plans</a>
            <a href="/create" className="ak-cta">
              Create a product
            </a>
          </div>
        )}
      </main>
    </Workspace>
  );
}
