import { useState } from "react";
import {
  Package,
  CalendarDays,
  Megaphone,
  Headphones,
  Plus,
  Ticket,
  ArrowUpRight,
} from "lucide-react";
import { ugx } from "../lib/market";
import { money } from "../lib/price";
import { eventTime } from "../lib/event-format";

export default function VendorOverview({
  user,
  vendor,
  paid,
  now,
  earnings,
  mode,
}) {
  const { events, products, ugxSales } = vendor;
  const [showAll, setShowAll] = useState(false);
  const usd = new Map();
  let usdGross = 0;
  for (const row of paid) {
    const item = usd.get(row.product) || { gross: 0, sales: 0 };
    item.gross += Number(row.amount);
    item.sales += Number(row.qty);
    usdGross += Number(row.amount);
    usd.set(row.product, item);
  }
  const tickets = events.reduce((n, e) => n + Number(e.tickets), 0);
  const ticketGross = events.reduce((n, e) => n + Number(e.gross), 0);
  const live = products.filter((p) => p.published).length;
  return (
    <section className="ak-vendor">
      <div className="ak-vendor-head">
        <div>
          <h1>Vendor dashboard</h1>
          <small>Signed in as {user.email}</small>
        </div>
        <nav aria-label="Publish">
          <a className="btn" href="/create">
            <Plus size={17} />
            New product
          </a>
          <a className="btn" href="/events/new">
            <Ticket size={17} />
            New event
          </a>
        </nav>
      </div>
      <nav className="ak-shortcuts" aria-label="Vendor tools">
        {[
          [Package, "My products", "/products"],
          [CalendarDays, "My events", "/events/manage"],
          [Megaphone, "Premium promotions", "/premium"],
          [Headphones, "Vendor support", "/support"],
        ].map(([Icon, label, href]) => (
          <a href={href} key={href}>
            <Icon size={21} />
            {label}
          </a>
        ))}
      </nav>
      <div className="ak-vendor-totals">
        {[
          ["UGX product sales", ugx(ugxSales), "/earn?view=vendor"],
          ["USD product sales", money(usdGross), "/dashboard/sales"],
          ["Ticket sales", ugx(ticketGross), "/events/manage"],
          ["Mobile Money earnings", ugx(earnings), "/wallet"],
        ].map(([label, amount, href]) => (
          <a className="panel" key={label} href={href}>
            <span>
              {label}
              <ArrowUpRight size={16} />
            </span>
            <strong>{amount}</strong>
          </a>
        ))}
      </div>
      <small>
        All-time sales before fees. Mobile Money earnings include pending
        payouts.{" "}
        {["local", "sandbox"].includes(mode) && "Mobile Money is in test mode."}
      </small>
      <div className="ak-vendor-lists">
        <section className="panel">
          <div className="ug-row">
            <h2>Product performance</h2>
            <a href="/products">View all →</a>
          </div>
          <small>
            {live} published · {products.length - live} private
          </small>
          {!products.length && (
            <p>
              <a href="/create">Add your first product →</a>
            </p>
          )}
          {(showAll ? products : products.slice(0, 5)).map((p) => {
            const { sales, gross } = p.ugx
              ? p
              : usd.get(p.id) || { sales: 0, gross: 0 };
            return (
              <div className="ak-vendor-item" key={p.id}>
                <a href={p.managed ? "/wallet" : "/products/" + p.id + "/edit"}>
                  {p.title}
                </a>
                <small>
                  {p.published
                    ? "Published"
                    : p.managed
                      ? "Unpublished"
                      : "Draft"}{" "}
                  · {sales} {p.price ? "sold" : "claimed"} ·{" "}
                  {p.ugx ? ugx(gross) : money(gross)}
                </small>
                {p.published ? (
                  <a href={"/l/" + p.id}>Public page ↗</a>
                ) : (
                  <a
                    href={p.managed ? "/wallet" : "/products/" + p.id + "/edit"}
                  >
                    {p.managed ? "Manage listing" : "Edit draft"}
                  </a>
                )}
              </div>
            );
          })}
          {products.length > 5 && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll(!showAll)}
            >
              {showAll ? "Show fewer products" : "Show all product results"}
            </button>
          )}
          <a href="/earn?view=vendor">UGX sales and referrals →</a>
        </section>
        <section className="panel">
          <div className="ug-row">
            <h2>Events</h2>
            <a href="/events/manage">View all →</a>
          </div>
          <small>
            {tickets} tickets booked ·{" "}
            {events.filter((e) => e.state === "draft").length} drafts
          </small>
          {!events.length && (
            <p>
              <a href="/events/new">Create your first event →</a>
            </p>
          )}
          {events.slice(0, 5).map((e) => (
            <div className="ak-vendor-item" key={e.id}>
              <a href={"/events/" + e.id + "/manage"}>{e.title}</a>
              <small>
                {eventTime(e.starts, "day")} ·{" "}
                {e.state === "cancelled"
                  ? "Cancelled"
                  : now >= e.ends
                    ? "Ended"
                    : e.state}{" "}
                · {e.tickets}/{e.capacity} booked · {ugx(Number(e.gross))}
              </small>
              <a href={"/events/" + e.id + "/manage"}>
                {e.state === "draft"
                  ? "Review and publish →"
                  : "Manage event →"}
              </a>
            </div>
          ))}
        </section>
      </div>
    </section>
  );
}
