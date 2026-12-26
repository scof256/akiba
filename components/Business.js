import VendorOverview from "./VendorOverview";
import { Form, date } from "./Shared";
import { money } from "../lib/price";
const sum = (rows, key) => rows.reduce((s, x) => s + Number(x[key]), 0);
export default function Business({
  view,
  vendor,
  earnings,
  mode,
  user,
  rows,
  followers = [],
  connected,
  mail,
  queued,
  productCount,
  origin,
  invitation,
  unavailable,
  now,
  reports = [],
  offers = [],
}) {
  const paid = rows.filter((r) => r.state !== "refunded");
  const customers = [...new Set(paid.map((r) => r.email))];
  if (view === "charge")
    return (
      <>
        <h1>Why is there a charge?</h1>
        <p>
          Check your purchase history and compare the amount and date with your
          statement.
        </p>
        {!user ? (
          <a href="/login?next=/charge">Log in to see purchases</a>
        ) : (
          rows.map((r) => (
            <p key={r.id}>
              {date(r.created)} · {r.title} · {money(r.amount + r.tax)} ·{" "}
              {r.state}
            </p>
          ))
        )}
        <a href="/help">Get help</a>
      </>
    );
  if (view === "customers" || view === "audience" || view === "followers") {
    const people = view === "followers" ? rows : followers;
    const emails = [
      ...new Set([
        ...(view === "followers" ? [] : customers),
        ...(view === "customers" ? [] : people.map((r) => r.email)),
      ]),
    ];
    return (
      <>
        <h1 className="capitalize">{view}</h1>
        <h2>{emails.length} people</h2>
        {emails.map((email) => (
          <section key={email} className="panel pad">
            <strong>{email}</strong>
            <span>
              {customers.includes(email)
                ? "Customer · " +
                  money(
                    sum(
                      paid.filter((r) => r.email === email),
                      "amount",
                    ),
                  )
                : "Follower"}
            </span>
          </section>
        ))}
      </>
    );
  }
  if (["payouts", "taxes", "payments"].includes(view)) {
    return (
      <>
        <h1>{view === "taxes" ? "Tax center" : "Payouts"}</h1>
        <div className="panel pad">
          <p>Sales {money(sum(paid, "amount"))}</p>
          <p>Platform fees {money(sum(paid, "fee"))}</p>
          <p>Tax collected {money(sum(paid, "tax"))}</p>
          <h2>
            Sales less platform fees{" "}
            {money(sum(paid, "amount") - sum(paid, "fee"))}
          </h2>
          <p>
            These estimates exclude processor adjustments. Check Stripe for
            actual payout balances and tax filings.
          </p>
          <a href="/api/ledger">Download transaction report</a>
        </div>
        <Form
          className="panel pad"
          action="connect"
          label={connected ? "Continue Stripe onboarding" : "Connect Stripe"}
        >
          <p>Verify your payout account to accept paid orders.</p>
        </Form>
        <a href="/payouts/taxes">Tax center</a>
      </>
    );
  }
  if (view === "churn") {
    const subs = [...new Set(rows.map((r) => r.subscription).filter(Boolean))];
    const canceled = subs.filter((s) =>
      rows.some((r) => r.subscription === s && r.state === "canceled"),
    ).length;
    return (
      <>
        <h1>Churn</h1>
        <div className="panel pad">
          <h2>{subs.length - canceled} active memberships</h2>
          <p>
            {canceled} cancellations ·{" "}
            {subs.length ? ((100 * canceled) / subs.length).toFixed(1) : 0}% of
            all subscriptions
          </p>
        </div>
      </>
    );
  }
  if (view === "dashboard" || view === "sales") {
    return (
      <>
        {view === "dashboard" ? (
          <VendorOverview {...{ user, vendor, paid, now, earnings, mode }} />
        ) : (
          <div className="bar">
            <h1>Sales</h1>
            <a href="/earn?view=vendor">UGX sales &amp; earnings →</a>
            <a href="/events/manage">Ticket sales →</a>
          </div>
        )}
        {view === "dashboard" && (
          <h2 className="ak-activity">USD sales and audience</h2>
        )}
        <div className="ak-stats">
          {[
            ["USD sales", money(sum(paid, "amount"))],
            ...[7, 28].map((days) => [
              "Last " + days + " days",
              money(
                sum(
                  paid.filter(
                    (r) => Number(r.created) >= now - days * 86400000,
                  ),
                  "amount",
                ),
              ),
            ]),
            ["Customers", customers.length],
            ["Followers", followers.length],
          ].map(([name, value]) => (
            <div key={name} className="panel pad">
              {name}
              <h2>{value}</h2>
            </div>
          ))}
        </div>
        {view === "dashboard" && (
          <>
            <Earnings now={now} paid={paid} />
            <h2>Getting started</h2>
            <div className="panel pad">
              <a href="/settings/payments">
                {connected ? "✓" : "○"} Connect a payout method
              </a>
              <a href="/products">
                {productCount ? "✓" : "○"} Publish a product
              </a>
              <a href="/customers">
                {paid.length ? "✓" : "○"} Make your first sale
              </a>
            </div>
          </>
        )}
        <h2 className="ak-activity">Recent USD and free orders</h2>
        {!rows.length && <p>No USD or free orders yet.</p>}
        {rows.map((r) => (
          <div className="row" key={r.id}>
            <span>
              {date(r.created)} · {r.title} · {r.email}
            </span>
            <span>
              {money(r.amount)} · {r.state}
            </span>
            {view === "sales" && !r.subscription && r.state === "paid" && (
              <Form
                action="refund"
                onSubmit={(e) => {
                  if (!confirm("Refund the entire checkout and revoke access?"))
                    e.preventDefault();
                }}
                fields={{ id: r.id }}
                label="Refund checkout"
              />
            )}
          </div>
        ))}
        <a href="/api/ledger">Export CSV</a>
      </>
    );
  }
  if (view === "discounts")
    return (
      <>
        <h1>Discounts</h1>
        <Form className="panel pad" action="discount" label="Save discount">
          <input required name="code" placeholder="Discount code" />
          <input
            required
            type="number"
            min="1"
            max="100"
            name="percent"
            placeholder="Percentage off"
          />
        </Form>
        {rows.map((r) => (
          <div className="row" key={r.code}>
            {r.code} · {r.percent}%
            <Form
              action="discount"
              fields={{ code: r.code, remove: 1 }}
              label="Remove"
            />
          </div>
        ))}
      </>
    );
  const picker = (name) => (
    <select name={name} required>
      <option value="">Select product</option>
      {rows.map((r) => (
        <option value={r.id} key={r.id}>
          {r.title}
        </option>
      ))}
    </select>
  );
  const title = (id) => rows.find((r) => r.id === id)?.title;
  if (view === "upsells")
    return (
      <>
        <h1>Upsells</h1>
        <Form action="upsell" className="panel pad" label="Add offer">
          When a buyer adds{picker("id")}Recommend{picker("offer")}
        </Form>
        {offers.map((o) => (
          <div className="row" key={o.product}>
            {title(o.product)} → {title(o.offer)}
            <Form
              action="upsell"
              fields={{ id: o.product, remove: 1 }}
              label="Remove"
            />
          </div>
        ))}
      </>
    );
  if (view === "piracy_reports")
    return (
      <>
        <h1>Piracy reports</h1>
        <Form className="panel pad" action="report" label="Save report">
          <p>
            Keep a private record of unauthorized copies. Saving does not send a
            takedown notice.
          </p>
          {picker("id")}
          <input name="url" type="url" required placeholder="Infringing URL" />
        </Form>
        {reports.map((r) => (
          <p key={r.id}>
            {date(r.created)} · {title(r.product)} · {r.url}
          </p>
        ))}
      </>
    );
  if (view === "widgets")
    return (
      <>
        <h1>Widgets</h1>
        <p>Copy a buy button for your website.</p>
        {!user ? (
          <a href="/login?next=/widgets">Log in to view your products</a>
        ) : (
          rows
            .filter((p) => p.published)
            .map((p) => (
              <div className="panel pad" key={p.id}>
                {p.title}
                <textarea
                  readOnly
                  value={
                    '<a href="' + origin + "/l/" + p.id + '">Buy on AKIBA</a>'
                  }
                />
              </div>
            ))
        )}
      </>
    );
  if (view === "workflows" || view === "emails") {
    const auto = view === "workflows";
    return (
      <>
        <h1 className="capitalize">{view}</h1>
        <Form
          action="message"
          className="panel pad"
          fields={{ kind: view }}
          label={auto ? "Enable workflow" : "Publish to library"}
        >
          <p>
            {auto
              ? "Deliver this message to each buyer’s library after purchase."
              : "Publish to the libraries of your customers and followers. Email copies are optional and require a separate send step."}
          </p>
          {mail && !auto && (
            <label>
              <input type="checkbox" name="mail" />
              Queue email copies for followers who opted in
            </label>
          )}
          <input required name="subject" placeholder="Subject" />
          <textarea
            name="body"
            rows={6}
            required
            placeholder="Write a message"
          />
        </Form>
        {!auto && mail && queued > 0 && (
          <Form
            action="deliver"
            label={"Send next " + Math.min(10, queued) + " queued emails"}
          >
            {queued} queued
          </Form>
        )}
        {rows.map((r) => (
          <section className="panel pad" key={r.id}>
            <h2>{r.subject}</h2>
            {r.body}
            <p>{r.delivered} deliveries</p>
            <Form
              action="message"
              fields={{ kind: view, id: r.id, remove: 1 }}
              label="Remove"
            />
          </section>
        ))}
      </>
    );
  }
  return (
    <>
      <h1 className="capitalize">{view}</h1>
      {view === "affiliates" && (
        <section className="panel pad">
          <h2>AKIBA affiliate network</h2>
          <p>
            Earn 10% on eligible Mobile Money sales. AKIBA pays your linked
            wallet directly.
          </p>
          <a href="/earn" className="btn">
            Find products to promote
          </a>
          <a href="/earn?view=affiliate">My commissions →</a>
          <a href="/earn?view=vendor">Vendor performance →</a>
          <h2>USD referral contacts</h2>
        </section>
      )}
      {invitation && (
        <Form
          action="join"
          fields={{ id: invitation.id }}
          className="panel pad"
          label="Accept invitation"
        >
          {invitation.creator} invites you to access their products as{" "}
          {invitation.role}.
        </Form>
      )}
      {unavailable && (
        <p>
          Invitation unavailable. Check that you signed in with the invited
          email.
        </p>
      )}
      <Form
        action="contact"
        className="panel pad"
        fields={{ kind: view }}
        label="Add contact"
      >
        <p>
          {view === "affiliates"
            ? "These USD links track sales only. Arrange any USD commissions with your contacts separately."
            : "Share an invitation link privately with the intended recipient. Viewers can see your catalog including drafts. Editors can also change existing products and their files."}
        </p>
        <input type="email" required name="email" placeholder="Email" />
        {view === "affiliates" ? (
          <input name="role" placeholder="Notes" />
        ) : (
          <select name="role">
            <option value="viewer">Product viewer</option>
            <option value="editor">Product editor</option>
          </select>
        )}
      </Form>
      {rows.map((r) => (
        <div key={r.id} className="panel pad">
          {r.email} · {r.role}
          {view !== "affiliates" &&
            (Number(r.joined) ? (
              <p>Active</p>
            ) : (
              <label>
                Invitation link
                <input
                  readOnly
                  value={origin + "/settings/team?invite=" + r.id}
                />
              </label>
            ))}
          {view === "affiliates" && (
            <>
              <input
                readOnly
                value={origin + "/creator/" + user.id + "?ref=" + r.id}
              />
              {r.conversions} referrals
            </>
          )}
          <Form
            action="contact"
            fields={{ kind: view, id: r.id, remove: 1 }}
            label="Remove"
          />
        </div>
      ))}
    </>
  );
}

function Earnings({ now, paid }) {
  const start = Math.floor(now / 86400000) - 6;
  const totals = Array(7).fill(0);
  for (const sale of paid) {
    const day = Math.floor(Number(sale.created) / 86400000) - start;
    if (day >= 0 && day < 7)
      totals[day] += Number(sale.amount) - Number(sale.fee);
  }
  const peak = Math.max(1, ...totals);
  const days = new Intl.DateTimeFormat("en", {
    weekday: "short",
    timeZone: "UTC",
  });
  return (
    <section className="ak-chart-wrap panel pad">
      <div className="ak-chart-head">
        <h2>Weekly earnings · USD</h2>
        <a href="/payouts">View payouts →</a>
      </div>
      <div className="ak-chart">
        {totals.map((n, i) => (
          <div key={i}>
            <strong>{money(n)}</strong>
            <span
              style={{ height: ((peak > 1 ? 112 : 45) * n) / peak + 3 + "px" }}
            />
            {days.format((start + i) * 86400000)}
          </div>
        ))}
      </div>
      <p>
        {totals.some(Boolean)
          ? "Sales after platform fees · Last 7 days, UTC"
          : "Your daily earnings will appear here after your first sale."}
      </p>
    </section>
  );
}
