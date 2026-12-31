import { useState } from "react";
import Admin from "../../components/admin/Layout";
import { kaCyberConfig, collectionMethods } from "../../lib/ak-config";
import { member, query } from "../../lib/db";
import { can } from "../../lib/permissions";
import { verificationRequired } from "../../lib/seller-settings";

export async function getServerSideProps({ req, res }) {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await member(req);
  if (!user)
    return {
      redirect: {
        destination: "/login?next=%2Fadmin%2Fsettings",
        permanent: false,
      },
    };
  if (!can(user, "admin")) return { notFound: true };
  const checkout = kaCyberConfig();
  if (checkout.mode && checkout.mode !== "disabled") {
    const [binding] = await query(
      "SELECT setting FROM ak_runtime WHERE name='mode'",
    );
    if (binding && binding.setting !== checkout.mode)
      checkout.issues.push(
        "Use a separate database for this payment environment.",
      );
    try {
      await query("SELECT session_id FROM ak_kacyber_sessions LIMIT 0");
    } catch (error) {
      if (error.code !== "42P01") throw error;
      checkout.issues.push(
        "Apply the KaCyberPay checkout migration to this database.",
      );
    }
  }
  return {
    props: {
      user,
      initial: await verificationRequired(),
      checkout,
      methods: collectionMethods(),
    },
  };
}

export default function Settings({ user, initial, checkout, methods }) {
  const [saved, setSaved] = useState(initial);
  const [required, setRequired] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/v1/seller-settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ required, previous: saved }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not save settings.");
      setSaved(result.required);
      setMessage("Settings saved.");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Admin user={user} section="settings">
      <form className="aa-panel aa-policy" onSubmit={submit}>
        <div className="aa-row">
          <h2>Seller verification</h2>
          <small>Current setting · {saved ? "Required" : "Optional"}</small>
        </div>
        <label>
          <span>Require seller verification for publishing and payouts</span>
          <input
            role="switch"
            type="checkbox"
            checked={required}
            disabled={busy}
            aria-describedby="policy-effect"
            onChange={(e) => {
              setRequired(e.target.checked);
              setMessage("");
              setError("");
            }}
          />
        </label>
        <p id="policy-effect">
          {required
            ? "Sellers need approval to publish products and events or receive payouts. They can still save drafts."
            : "Signed-in sellers can publish products and events and receive payouts without AKIBA approval. This includes sellers with pending or rejected applications."}
        </p>
        <small>
          Changes apply to all sellers and queued payouts. Existing listings
          stay visible. Suspensions, listing holds and payment provider checks
          still apply.
        </small>
        <div className="aa-buttons">
          <button disabled={busy || saved === required}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          {message && <span role="status">{message}</span>}
          {error && <span role="alert">{error}</span>}
        </div>
      </form>
      <section id="checkout" className="aa-panel aa-policy">
        <div className="aa-row">
          <h2>KaCyberPay checkout</h2>
          <small>
            {!checkout.mode
              ? "Not configured"
              : checkout.issues.length
                ? "Setup incomplete"
                : checkout.mode === "sandbox"
                  ? "Sandbox"
                  : "Live configuration"}
          </small>
        </div>
        {checkout.issues.length ? (
          checkout.issues.map((issue) => <p key={issue}>{issue}</p>)
        ) : (
          <>
            <p>
              {[
                "Online checkout · Mobile Money and debit cards",
                methods.includes("mtn") && "Direct MTN and Airtel Money",
                methods.includes("card") && "Direct Visa and Mastercard",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {checkout.mode === "sandbox" && (
              <p>
                Product tests only. Test payments issue no licenses or earnings.
              </p>
            )}
            <small>
              These checks cover server settings and database setup. Confirm
              merchant activation and callback delivery with KaCyberPay.
            </small>
          </>
        )}
      </section>
    </Admin>
  );
}
