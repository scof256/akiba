import { useState } from "react";
import { member } from "../lib/db";
import { earnings } from "../lib/earnings";
import { money } from "../lib/price";
export async function getServerSideProps({ req, res }) {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await member(req);
  if (!user)
    return {
      redirect: { destination: "/login?next=/earnings", permanent: false },
    };
  return { props: await earnings(user) };
}
export default function Earnings({
  mode,
  admin,
  pending_usd,
  available_usd,
  kyc,
  queue,
  history,
  identities,
}) {
  const [error, set] = useState(""),
    [busy, wait] = useState(false);
  async function send(data, confirm) {
    if (busy || (confirm && !window.confirm(confirm))) return;
    wait(true);
    try {
      const r = await fetch("/api/v1/trust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw Error((await r.json()).error);
      location.reload();
    } catch (e) {
      set(e.message);
      wait(false);
    }
  }
  const action = (fn) => (e) => {
    e.preventDefault();
    fn(Object.fromEntries(new FormData(e.currentTarget)));
  };
  return (
    <main className="akiba ug-page ug-stack core">
      <a href="/dashboard">← AKIBA · Dashboard</a>
      <h1>Earnings and verification</h1>
      {!["live", "pesapal-live"].includes(mode) && (
        <p role="status">
          {mode === "disabled"
            ? "Payments are disabled."
            : "Test environment. No real payouts."}
        </p>
      )}
      {error && <strong role="alert">{error}</strong>}
      <section className="ug-card ug-stack">
        <h2>{money(available_usd)} available</h2>
        <p>
          {money(pending_usd)} pending · Seven-day hold. Ticket sales also wait
          for the event to end.
        </p>
        <p>
          Pesapal and UGX sales after fees. Open disputes are excluded.
          Withdrawal requests reserve funds immediately.
        </p>
        <b>Identity check · {kyc?.kyc || "Not submitted"}</b>
        {(!kyc || kyc.kyc === "rejected") && (
          <form
            className="ug-stack"
            onSubmit={action((data) => send({ ...data, action: "submit" }))}
          >
            <label>
              Identity review reference from AKIBA support
              <input
                name="evidence"
                required
                placeholder="Reference only, never an ID image or PIN"
              />
            </label>
            <button disabled={busy}>Request verification</button>
          </form>
        )}
        {kyc?.kyc === "verified" && (
          <form
            className="ug-stack"
            onSubmit={action((data) =>
              send(
                { ...data, action: "withdraw", id: crypto.randomUUID() },
                "Reserve $" + data.amount + " for withdrawal?",
              ),
            )}
          >
            <label>
              Payout method
              <select name="method">
                <option value="momo">Mobile Money · $10 minimum</option>
                <option value="bank">Bank · $50 minimum</option>
              </select>
            </label>
            <label>
              Amount in USD
              <input name="amount" type="number" min="10" step=".01" required />
            </label>
            <label>
              MoMo number or bank beneficiary reference
              <input name="destination" required />
            </label>
            <button disabled={busy}>Request payout</button>
          </form>
        )}
        {history.map((h, i) => (
          <p key={i}>
            {new Date(Number(h.created)).toISOString().slice(0, 10)} ·{" "}
            {h.method} · {money(h.cents)} · {h.state}
          </p>
        ))}
      </section>
      {admin && (
        <>
          <h2>Admin · Identity checks</h2>
          <p>
            Verify the seller against the original records. Confirm KACITA
            membership separately.
          </p>
          {identities.map((i) => (
            <form
              key={i.member}
              className="ug-card ug-stack"
              onSubmit={action((data) =>
                send(
                  {
                    action: "identity",
                    id: i.member,
                    updated: i.updated,
                    state: "verified",
                    kacita: !!data.kacita,
                  },
                  "Confirm identity and badge selection?",
                ),
              )}
            >
              <b>
                {i.email} · {i.kyc}
              </b>
              <span>Reference · {i.evidence}</span>
              <label>
                <input
                  type="checkbox"
                  name="kacita"
                  defaultChecked={!!i.kacita}
                />{" "}
                KACITA membership checked
              </label>
              <div className="ug-row">
                <button disabled={busy}>Verify</button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    send(
                      {
                        action: "identity",
                        id: i.member,
                        state: "rejected",
                        updated: i.updated,
                      },
                      "Reject or revoke verification?",
                    )
                  }
                >
                  Reject
                </button>
              </div>
            </form>
          ))}
          <h2>Admin · Payouts</h2>
          <p>
            Check the beneficiary against the verified identity before approval.
            Record payment only after the provider confirms settlement.
          </p>
          {!queue.length && <p>No outstanding requests.</p>}
          {queue.map((r) => (
            <article key={r.id} className="ug-card ug-stack">
              <b>
                {money(r.cents)} · {r.email} · {r.kyc}
              </b>
              <span>
                {r.method} · {r.destination} · {r.state}
              </span>
              <small>{r.id}</small>
              {r.state === "pending" ? (
                <div className="ug-row">
                  {["approved", "rejected"].map((a) => (
                    <button
                      key={a}
                      disabled={busy}
                      onClick={() =>
                        send(
                          { action: a, id: r.id },
                          "Mark " +
                            money(r.cents) +
                            " to " +
                            r.destination +
                            " as " +
                            a +
                            "?",
                        )
                      }
                    >
                      {a === "approved" ? "Approve" : "Reject"}
                    </button>
                  ))}
                </div>
              ) : (
                <form
                  className="ug-stack"
                  onSubmit={action((data) =>
                    send(
                      { ...data, action: "paid", id: r.id },
                      "Confirm payment was sent and settled?",
                    ),
                  )}
                >
                  <input
                    required
                    name="reference"
                    placeholder="Provider settlement reference"
                  />
                  <button disabled={busy}>Record settlement</button>
                </form>
              )}
            </article>
          ))}
        </>
      )}
    </main>
  );
}
