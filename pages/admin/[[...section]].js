import { money } from "../../lib/price";
import { useState } from "react";
import {
  Search,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
} from "lucide-react";
import Admin, { icons } from "../../components/admin/Layout";
import { Records } from "../../components/admin/Records";
import { Stamp, State, price, Seller } from "../../components/admin/Shared";
import { can, roleNames } from "../../lib/permissions";
import { adminPage } from "../../lib/admin";
import {
  adminUrl,
  statusFilters,
  visibleSections,
} from "../../lib/admin-pages";

export async function getServerSideProps(context) {
  return adminPage(context);
}

const names = {
  users: "Registered users",
  vendors: "Awaiting review",
  products: "Published products",
  events: "Published events",
  support: "Open requests",
  purchases: "Paid sales · 30 days",
  review: "Open disputes",
  categories: "Visible categories",
};
const placeholders = {
  users: "Email, name, handle or user ID",
  products: "Title, seller email or product ID",
  events: "Event, venue, organiser email or ID",
  purchases: "Buyer, seller, product or order ID",
  payouts: "Seller, product, payout or order ID",
  activity: "Actor, action, subject or reason",
};

function AdminDashboard({
  user,
  metrics,
  reports,
  pending,
  recent,
  changes,
  mode,
}) {
  const choices = visibleSections(user).filter(([key]) => placeholders[key]);
  const [section, setSection] = useState(choices[0]?.[0]);
  const [userIdentifier, setUserIdentifier] = useState("");
  return (
    <>
      {section && (
        <form action={adminUrl(section)} className="aa-search">
          <select
            aria-label="Search in"
            value={section}
            onChange={(e) => setSection(e.target.value)}
          >
            {choices.map(([key, title]) => (
              <option key={key} value={key}>
                {title}
              </option>
            ))}
          </select>
          <input
            type="text"
            name="query"
            value={userIdentifier}
            onChange={(e) => setUserIdentifier(e.target.value)}
            placeholder={placeholders[section]}
            maxLength={100}
            aria-label="Search records"
            autoComplete="off"
          />
          <button>
            <Search size={17} />
            Search
          </button>
        </form>
      )}
      <div className="aa-metrics">
        {Object.entries(metrics).map(([key, value]) => {
          const Icon = icons[key];
          return (
            <a
              href={key === "purchases" ? "/admin/sales" : adminUrl(key)}
              key={key}
            >
              <div className="aa-row">
                <Icon size={20} />
                <ArrowUpRight size={16} />
              </div>
              <strong>{value.toLocaleString("en-UG")}</strong>
              {names[key]}
            </a>
          );
        })}
      </div>
      {can(user, "vendors") && (
        <div className="aa-pair">
          <section className="aa-panel">
            <div className="aa-row">
              <h2>Vendor applications</h2>
              <a href="/admin/vendors">View all</a>
            </div>
            {pending.length ? (
              pending.map((v) => (
                <a
                  className="aa-task"
                  href={"/admin/vendors?member=" + v.member}
                  key={v.id}
                >
                  <span>
                    {v.legal_name}
                    <small>
                      <Stamp date={v.submitted} />
                    </small>
                  </span>
                  <ArrowRight size={16} />
                </a>
              ))
            ) : (
              <Clear>No applications waiting</Clear>
            )}
          </section>
          <section className="aa-panel">
            <div className="aa-row">
              <h2>Reported listings</h2>
              {can(user, "support") && <a href="/support?queue=1">Inbox</a>}
            </div>
            {reports.length ? (
              reports.map((r) => (
                <a
                  className="aa-task"
                  href={adminUrl(r.kind + "s", r.listing)}
                  key={r.ticket}
                >
                  <span>
                    {r.title}
                    <small>
                      {r.kind} · <Stamp date={r.created} />
                    </small>
                  </span>
                  <ArrowRight size={16} />
                </a>
              ))
            ) : (
              <Clear>No open reports</Clear>
            )}
          </section>
        </div>
      )}
      {can(user, "payments") && (
        <div className={can(user, "admin") ? "aa-pair" : undefined}>
          <section className="aa-panel">
            <div className="aa-row">
              <h2>Recent purchases</h2>
              <a href="/admin/purchases">View all</a>
            </div>
            <small>Mobile Money · {mode}</small>
            {recent.length ? (
              recent.map((r) => (
                <a
                  className="aa-task"
                  key={r.id}
                  href={adminUrl("purchases", r.id)}
                >
                  <span>
                    {r.title}
                    <small>
                      <Stamp date={r.created} />
                    </small>
                  </span>
                  <span>
                    {price(r.currency, r.amount)}
                    <small>{r.status}</small>
                  </span>
                </a>
              ))
            ) : (
              <p>No purchases recorded yet.</p>
            )}
          </section>
          {can(user, "admin") && (
            <section className="aa-panel">
              <div className="aa-row">
                <h2>Recent activity</h2>
                <a href="/admin/activity">View log</a>
              </div>
              {changes.length ? (
                changes.map((c) => (
                  <div className="aa-entry" key={c.id}>
                    <strong>{c.action}</strong>
                    <small>
                      {c.actor || "Initial setup"} · <Stamp date={c.created} />
                    </small>
                  </div>
                ))
              ) : (
                <p>No staff changes recorded yet.</p>
              )}
            </section>
          )}
        </div>
      )}
      {!can(user, "admin") && (
        <section className="aa-panel">
          <h2>Staff tools</h2>
          <div className="aa-tools">
            {visibleSections(user)
              .slice(1)
              .map(([key, label]) => (
                <a href={adminUrl(key)} key={key}>
                  {label}
                  <ChevronRight size={15} />
                </a>
              ))}
          </div>
        </section>
      )}
    </>
  );
}
function Clear({ children }) {
  return (
    <p className="aa-clear">
      <CheckCircle2 size={18} />
      {children}
    </p>
  );
}

function AdminAction({ section, id, actions }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e) {
    e.preventDefault();
    const action = e.nativeEvent.submitter?.value;
    if (!action || busy) return;
    const reason = new FormData(e.currentTarget).get("reason");
    if (
      action !== "note" &&
      !window.confirm(actions.find(([k]) => k === action)[2])
    )
      return;
    setBusy(true);
    try {
      const response = await fetch("/api/v1/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section, id, action, reason }),
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Could not save this change.");
      location.reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <form className="aa-panel aa-action" onSubmit={submit}>
      <h2>
        {section === "users"
          ? "Account security"
          : section === "products"
            ? "Manage product"
            : "Moderation"}
      </h2>
      <label>
        Internal note or reason
        <textarea
          name="reason"
          required
          minLength={3}
          maxLength={500}
          rows={3}
        />
      </label>
      <div className="aa-buttons">
        {actions.map(([key, label]) => (
          <button
            value={key}
            key={key}
            className={
              ["delete", "block", "signout"].includes(key) ? "aa-danger" : ""
            }
            disabled={busy}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
function Profile({ item, user, tab }) {
  const base = adminUrl("users", item.id);
  return (
    <>
      <div className="aa-panel">
        <div className="aa-row">
          <h2>{item.name || item.email}</h2>
          <State value={item.vendor || "unverified"} />
        </div>
        <p>
          {item.email} {item.handle && " · @" + item.handle}
        </p>
        <small>{item.id}</small>
        <div className="aa-tabs">
          {[
            "profile",
            "purchases",
            "products",
            "events",
            "sales",
            "payouts",
          ].map((k) => (
            <a
              href={base + (k === "profile" ? "" : "/" + k)}
              key={k}
              aria-current={(tab || "profile") === k ? "page" : undefined}
            >
              {k}
            </a>
          ))}
        </div>
      </div>
      {!tab && (
        <>
          <div className="aa-panel">
            <dl>
              <dt>Registration</dt>
              <dd>
                {item.created ? (
                  <Stamp date={item.created} />
                ) : (
                  "Existing account"
                )}
              </dd>
              <dt>Staff permissions</dt>
              <dd>{roleNames(item.staff)}</dd>
              <dt>Listings</dt>
              <dd>
                {item.stats.products} products · {item.stats.events} events
              </dd>
              <dt>Active sessions</dt>
              <dd>{item.stats.sessions}</dd>
              <dt>Open support requests</dt>
              <dd>{item.stats.tickets}</dd>
            </dl>
            <div className="aa-buttons">
              <a href={"/admin/vendors?member=" + item.id}>Review vendor</a>
              {can(user, "roles") && (
                <a href={"/admin/roles?member=" + item.id}>Manage roles</a>
              )}
            </div>
          </div>
          {can(user, "roles") &&
            user.id !== item.id &&
            Number(item.stats.sessions) > 0 && (
              <AdminAction
                section="users"
                id={item.id}
                actions={[
                  [
                    "signout",
                    "End active AKIBA sessions",
                    "Sign this user out of AKIBA on all devices? They can sign back in.",
                  ],
                ]}
              />
            )}
        </>
      )}
    </>
  );
}
function Listing({ item, section, user }) {
  const event = section === "events",
    blocked = item.status === "blocked";
  return (
    <>
      <section className="aa-panel">
        <div className="aa-row">
          <h2>{item.title}</h2>
          <State value={item.status} />
        </div>
        <small>{item.id}</small>
        <dl>
          <dt>Seller</dt>
          <dd>
            <Seller item={{ ...item, viewer: user }}>{item.seller}</Seller>
          </dd>
          <dt>Created</dt>
          <dd>
            <Stamp date={item.created} />
          </dd>
          {event ? (
            <>
              <dt>Organiser</dt>
              <dd>{item.organizer}</dd>
              <dt>Venue</dt>
              <dd>{item.venue}</dd>
              <dt>Starts</dt>
              <dd>
                <Stamp date={item.starts} />
              </dd>
              <dt>Confirmed tickets</dt>
              <dd>
                {item.booked} / {item.capacity}
              </dd>
            </>
          ) : (
            <>
              <dt>Category</dt>
              <dd>
                {item.category || "Uncategorised"} · {item.kind}
              </dd>
              <dt>Price</dt>
              <dd>{price(item.currency, item.price)}</dd>
            </>
          )}
        </dl>
        <details>
          <summary>Description</summary>
          <p>{item.description || "No description provided."}</p>
        </details>
        <div className="aa-buttons">
          {item.status === "published" && (
            <a
              href={(event ? "/events/" : "/l/") + item.id}
              target="_blank"
              rel="noreferrer"
            >
              View listing <ArrowUpRight size={15} />
            </a>
          )}
          <a href={"/admin/vendors?member=" + item.owner}>Vendor record</a>
          {can(user, "payments") && (
            <a href={"/admin/purchases?product=" + item.id}>Purchases</a>
          )}
        </div>
      </section>
      {item.reports.length > 0 && (
        <section className="aa-panel">
          <h2>Customer reports</h2>
          {item.reports.map((r) => (
            <article className="aa-entry" key={r.ticket}>
              <p>{r.message}</p>
              <small>
                <Stamp date={r.created} /> · {r.answered ? "Answered" : "Open"}
              </small>
              {can(user, "support") && !r.answered && (
                <a href={"/support?queue=1#request-" + r.ticket}>
                  Open request
                </a>
              )}
            </article>
          ))}
        </section>
      )}
      {!event && user.id === item.owner && (
        <a
          href={
            item.status === "deleted" ? "/products?status=deleted" : "/products"
          }
        >
          Manage in My products →
        </a>
      )}
      {user.id !== item.owner && (
        <AdminAction
          section={section}
          id={item.id}
          actions={[
            ["note", "Add note"],
            ...(!event && can(user, "admin") && item.status === "published"
              ? [
                  [
                    "unpublish",
                    "Unpublish",
                    "Unpublish this product? The vendor can publish it again. Use Block listing to prevent republication.",
                  ],
                ]
              : []),
            ...(item.status === "cancelled" || item.status === "deleted"
              ? []
              : [
                  blocked
                    ? [
                        "release",
                        "Release hold",
                        "Remove this hold? The listing stays unpublished until the vendor publishes it again.",
                      ]
                    : [
                        "block",
                        "Block listing",
                        "Hide this listing and prevent republication? Existing purchases and tickets will remain valid.",
                      ],
                ]),
            ...(!event && can(user, "admin")
              ? [
                  item.status === "deleted"
                    ? [
                        "restore",
                        "Restore product",
                        "Restore this product as private? Any moderation hold will remain in place.",
                      ]
                    : [
                        "delete",
                        "Delete product",
                        "Move “" +
                          item.title +
                          "” to Deleted? Only an administrator can restore it. Existing purchases and subscriptions stay in place.",
                      ],
                ]
              : []),
          ]}
        />
      )}
      <section className="aa-panel">
        <h2>Review history</h2>
        {item.log.map((r, i) => (
          <article className="aa-entry" key={i}>
            <b>
              {r.action} · {r.email}
            </b>
            <p>{r.reason}</p>
            <small>
              <Stamp date={r.created} />
            </small>
          </article>
        ))}
        {item.changes.map((r, i) => (
          <div key={"log" + i} className="aa-entry">
            {r.action} · {r.actor}
            <small>
              <Stamp date={r.created} />
            </small>
          </div>
        ))}
        {!item.log.length && !item.changes.length && (
          <p>No recorded changes.</p>
        )}
      </section>
    </>
  );
}
function Purchase({ item, user }) {
  return (
    <section className="aa-panel">
      <div className="aa-row">
        <h2>
          {price(item.currency, item.amount)} · {item.title}
        </h2>
        <State value={item.status} />
      </div>
      <small>{item.id}</small>
      <dl>
        <dt>Buyer</dt>
        <dd>
          {can(user, "admin") && item.customer_member ? (
            <a href={adminUrl("users", item.customer_member)}>
              {item.customer}
            </a>
          ) : (
            item.customer
          )}
        </dd>
        <dt>Seller</dt>
        <dd>
          <Seller item={{ ...item, viewer: user }}>{item.seller}</Seller>
        </dd>
        <dt>Order date</dt>
        <dd>
          <Stamp date={item.created} />
        </dd>
        <dt>Quantity</dt>
        <dd>{item.qty}</dd>
        {item.detail && (
          <>
            <dt>Details</dt>
            <dd>{item.detail}</dd>
          </>
        )}
        {item.currency === "USD" && (
          <>
            <dt>Fee</dt>
            <dd>{money(item.fee || 0)}</dd>
            <dt>Tax</dt>
            <dd>{money(item.tax || 0)}</dd>
          </>
        )}
        {item.transfers.map((t) => (
          <div className="aa-payout" key={t.id}>
            <dt>{t.role} payout</dt>
            <dd>
              <a href={adminUrl("payouts", t.id)}>
                {price("UGX", t.amount)} · {t.status}
              </a>
            </dd>
          </div>
        ))}
        {item.dispute && (
          <>
            <dt>Dispute</dt>
            <dd>
              {item.dispute.status} · {item.dispute.reason}
            </dd>
          </>
        )}
      </dl>
      <div className="aa-buttons">
        {can(user, "vendors") && (
          <a href={adminUrl(item.kind, item.product)}>Listing record</a>
        )}
        <a href="/review">Payment reviews</a>
      </div>
    </section>
  );
}
function Sales({ days, totals, top }) {
  return (
    <>
      <div className="aa-tabs">
        {[7, 30, 90, 365].map((n) => (
          <a
            aria-current={n === days ? "page" : undefined}
            key={n}
            href={"?days=" + n}
          >
            {n} days
          </a>
        ))}
      </div>
      <div className="aa-metrics">
        {totals.map((t) => (
          <a key={t.currency} href="/admin/purchases?status=paid">
            {t.currency} gross sales
            <strong>{price(t.currency, t.gross)}</strong>
            {t.sales} paid transactions
          </a>
        ))}
      </div>
      <div className="aa-panel">
        <h2>Top listings by paid transactions</h2>
        <p>
          Excludes free items, refunds and promotion fees. Instalments count as
          separate payments.
        </p>
        {top.length ? (
          top.map((r) => (
            <a
              key={r.product}
              className="aa-task"
              href={"/admin/purchases?product=" + r.product}
            >
              <span>
                {r.title}
                <small>{r.seller}</small>
              </span>
              <span>
                {price(r.currency, r.gross)}
                <small>{r.sales} payments</small>
              </span>
            </a>
          ))
        ) : (
          <p>No paid sales for this period.</p>
        )}
      </div>
    </>
  );
}
function Browse({ filters, section, rows, more, user }) {
  const { q, status, product, page } = filters;
  const link = (n) =>
    "?" + new URLSearchParams({ query: q, status, product, page: n });
  return (
    <>
      <form className="aa-search">
        <input
          name="query"
          defaultValue={q}
          maxLength={100}
          placeholder={placeholders[section]}
          aria-label="Search records"
        />
        {product && <input type="hidden" name="product" value={product} />}
        {statusFilters[section] && (
          <select name="status" aria-label="Status" defaultValue={status}>
            <option value="">
              {section === "products" ? "All except deleted" : "Any status"}
            </option>
            {statusFilters[section].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        )}
        <button>
          <Search size={16} />
          Search
        </button>
        {(q || status || product) && <a href="?">Clear</a>}
      </form>
      <div className="aa-results">
        <Records rows={rows} section={section} viewer={user} />
      </div>
      <div className="aa-row">
        {page > 0 ? (
          <a href={link(page - 1)}>
            <ChevronLeft size={16} />
            Previous
          </a>
        ) : (
          <span />
        )}
        <small>Page {page + 1}</small>
        {more ? (
          <a href={link(page + 1)}>
            Next
            <ChevronRight size={16} />
          </a>
        ) : (
          <span />
        )}
      </div>
    </>
  );
}
export default function AdminPage(props) {
  const { user, section, tab, item, mode } = props;
  const current = tab === "sales" ? "purchases" : tab || section;
  const title = item
    ? {
        users: "User profile",
        products: "Product details",
        events: "Event details",
        purchases: "Purchase details",
        payouts: "Payout details",
      }[section]
    : null;
  return (
    <Admin user={user} section={section} title={title}>
      {section === "overview" && <AdminDashboard {...props} />}
      {item && section === "users" && <Profile {...props} />}
      {["purchases", "sales", "payouts"].includes(current) && (
        <small>Mobile Money · {mode}. USD receipts are shown separately.</small>
      )}
      {section === "sales" && <Sales {...props} />}
      {props.rows && <Browse {...props} section={current} />}
      {item && ["products", "events"].includes(section) && (
        <Listing {...props} />
      )}
      {item && section === "purchases" && <Purchase {...props} />}
      {item && section === "payouts" && (
        <Records rows={[item]} section={section} viewer={user} />
      )}
    </Admin>
  );
}
