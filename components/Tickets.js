import { PageIntro } from "./PageIntro";
import { useState, useRef, useEffect } from "react";
import { Button } from "@openuidev/react-ui/Button";
import {
  Download,
  ArrowRight,
  CheckCircle2,
  MapPin,
  Ticket,
  Clock,
} from "lucide-react";
import { Share, ResumeCheckout, Phone, Mode, useAction } from "./Uganda";
import { Banner, When, Pager, SearchBox, api, price } from "./EventShared";
import { eventTime, maxTickets, saleState } from "../lib/event-format";

export function EventList(props) {
  const { rows, filter, search, now } = props;
  function offer(e) {
    if (now >= e.closes) return "Sales closed";
    if (!e.remaining) return "Sold out";
    if (now < e.opens) return "Opens " + eventTime(e.opens, "day");
    if (!e.paidReady && e.paidOnly) return price(e.price) + " · Sales paused";
    if (!e.paidReady && e.mixed) return "Free tickets available";
    if (e.price) return "From " + price(e.price);
    return e.mixed ? "Free & paid tickets" : "Free admission";
  }
  return (
    <>
      <PageIntro
        title="Events in Uganda"
        art="tickets"
        description="Find concerts, workshops and meetups near you."
      >
        <SearchBox {...{ search, filter }} placeholder="Search events" />
      </PageIntro>
      <div className="ev-top">
        <h2>What’s on</h2>
        <div className="ev-filters">
          {Object.entries({
            all: "All events",
            week: "Next 7 days",
            free: "Free",
          }).map(([value, label]) => (
            <a
              key={value}
              aria-current={filter === value ? "page" : undefined}
              href={"?" + new URLSearchParams({ filter: value, q: search })}
            >
              {label}
            </a>
          ))}
        </div>
      </div>
      <section className="ev-cards">
        {rows.map((e) => (
          <a href={"/events/" + e.id} key={e.id} className="ev-card">
            <Banner event={e} />
            <div>
              <strong>{eventTime(e.starts)} EAT</strong>
              <h3>{e.title}</h3>
              <span className="ev-place">
                <MapPin size={16} />
                {e.venue}
              </span>
              <footer>
                <b>{offer(e)}</b>
                <ArrowRight size={18} />
              </footer>
            </div>
          </a>
        ))}
      </section>
      {!rows.length && (
        <div className="ev-empty">
          <Ticket size={38} />
          <h2>
            {search || filter !== "all"
              ? "No matching events"
              : "No upcoming events yet"}
          </h2>
          {search || filter !== "all" ? (
            <a href="/events">Clear filters</a>
          ) : (
            <p>Check back soon for new events.</p>
          )}
        </div>
      )}
      <Pager {...props} />
    </>
  );
}

export function EventDetail({
  event: e,
  now,
  origin,
  path,
  mine,
  user,
  pending,
  hosted,
  mode,
}) {
  const [selected, select] = useState(
    () =>
      e.types.find((t) => t.remaining && (!t.price || e.paidReady))?.id ||
      e.types[0].id,
  );
  const [qty, setQty] = useState(1),
    [time, setTime] = useState(now);
  const { error, busy, run } = useAction(),
    key = useRef(null);
  const tier = e.types.find((t) => t.id === selected);
  const state = saleState(e, time);
  const total = tier.price * qty;
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  function submit(event) {
    event.preventDefault();
    if (total && !e.paidReady) return;
    const data = new FormData(event.currentTarget);
    run(async () => {
      key.current ||= crypto.randomUUID();
      const booking = await api("reserve", {
        event: e.id,
        key: key.current,
        type: selected,
        names: data.getAll("attendee"),
        amount: total,
        phone: data.get("phone"),
        network: data.get("network"),
      });
      location.assign(booking.url || "/events/tickets/" + booking.id);
    });
  }
  return (
    <div className="ev-columns">
      <article className="ev-flow">
        <Banner event={e} />
        <div className="ev-tag">{state}</div>
        <h1>{e.title}</h1>
        {e.state === "published" && (
          <a className="ug-link" href={"/support?report=event-" + e.id}>
            Report this event
          </a>
        )}
        <When event={e} />
        <div className="ev-by">
          Hosted by <strong>{e.organizer}</strong>
        </div>
        <p className="ev-description">{e.description}</p>
        <div className="ug-row">
          <a className="ug-link" href={"mailto:" + e.contact}>
            Contact organizer
          </a>
          {e.state !== "draft" && (
            <Share title={e.title} path={path} origin={origin} />
          )}
        </div>
      </article>
      <form className="ug-card ug-stack ev-checkout" onSubmit={submit}>
        <div className="ug-row">
          <h2>Get tickets</h2>
          <Ticket />
        </div>
        {mine && (
          <a className="ug-link" href={path + "/manage"}>
            Manage this event →
          </a>
        )}
        {mine && hosted && !e.paidReady && e.types.some((t) => t.price) && (
          <a href="/wallet" className="ug-link">
            Check your payout wallet to accept KaCyberPay payments →
          </a>
        )}
        {state === "upcoming" && (
          <div className="ug-note">Sales open {eventTime(e.opens)} EAT</div>
        )}
        {state !== "on sale" && state !== "upcoming" && (
          <div className="ug-note">
            Tickets unavailable · {state}
            {state === "sold out" && (
              <div>
                <a href={path} className="ug-link">
                  Refresh availability
                </a>
              </div>
            )}
          </div>
        )}
        {!e.paidReady &&
          e.types.some((t) => t.price) &&
          state === "on sale" && (
            <small>
              Paid tickets are paused. Free tickets are still available.
            </small>
          )}
        <fieldset disabled={busy || !!pending}>
          <legend>Choose a ticket</legend>
          {e.types.map((t) => (
            <label className="ak-option" key={t.id}>
              <input
                type="radio"
                name="type"
                disabled={!t.remaining || (!!t.price && !e.paidReady)}
                checked={t.id === selected}
                onChange={() => {
                  select(t.id);
                  setQty(1);
                  key.current = null;
                }}
              />
              <span>
                {t.name}
                <small>
                  {!t.remaining
                    ? "Sold out"
                    : t.price && !e.paidReady
                      ? "Sales paused"
                      : t.remaining + " left"}
                </small>
              </span>
              <strong>{price(t.price)}</strong>
            </label>
          ))}
        </fieldset>
        {pending ? (
          <a className="ak-cta" href={"/events/tickets/" + pending}>
            Return to pending payment
          </a>
        ) : (
          state === "on sale" &&
          (!user ? (
            <>
              <p>Sign in to keep your tickets available on any device.</p>
              <a
                className="ak-cta"
                href={"/login?next=" + encodeURIComponent(path)}
              >
                Sign in to book
              </a>
              <a
                className="ug-link"
                href={"/signup?next=" + encodeURIComponent(path)}
              >
                Create an account
              </a>
            </>
          ) : mine && total > 0 ? (
            <p>Organizers can’t buy their own paid tickets.</p>
          ) : (
            <>
              <label>
                Quantity
                <select
                  value={qty}
                  onChange={(evt) => {
                    setQty(Number(evt.target.value));
                    key.current = null;
                  }}
                  disabled={busy}
                >
                  {Array.from(
                    { length: Math.min(maxTickets, tier.remaining) },
                    (_, i) => (
                      <option value={i + 1} key={i}>
                        {i + 1}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {Array.from({ length: qty }, (_, i) => (
                <label key={i}>
                  Attendee {i + 1} · Full name
                  <input name="attendee" maxLength={80} required />
                </label>
              ))}
              {total > 0 && (
                <>
                  <Mode mode={mode} />
                  <Phone hosted={hosted} />
                  <small>
                    Pay within 10 minutes or before the event ends, whichever
                    comes first.{" "}
                    {hosted
                      ? "Choose Mobile Money or debit card on KaCyberPay."
                      : "Only enter your PIN on your phone."}
                  </small>
                </>
              )}
              <div className="ug-row">
                <b>Total</b>
                <h3>{price(total)}</h3>
              </div>
              <small>
                Tickets appear in My tickets under {user.email}. The organizer
                sees this email and the attendee names. Each code admits one
                person. Contact the organizer to request cancellation.
              </small>
              {error}
              <Button
                type="submit"
                disabled={busy || (!e.paidReady && total > 0)}
              >
                {busy
                  ? "Reserving…"
                  : total
                    ? "Pay " + price(total) + (hosted ? " with KaCyberPay" : "")
                    : "Reserve free tickets"}
              </Button>
            </>
          ))
        )}
      </form>
    </div>
  );
}
function label(b, now) {
  if (b.status === "pending" && Number(b.expires) <= now) return "hold expired";
  return b.status === "review" ? "refund needs review" : b.status;
}
export function MyTickets(props) {
  const { rows, now } = props;
  return (
    <div className="ev-reader ev-flow">
      <h1>My tickets</h1>
      {!rows.length && (
        <div className="ev-empty">
          <Ticket size={34} />
          <h2>No bookings yet</h2>
          <a href="/events">Explore events →</a>
        </div>
      )}
      {rows.map((b) => (
        <a
          key={b.booking}
          className="ug-card ug-stack"
          href={"/events/tickets/" + b.booking}
        >
          <div className="ug-row">
            <span className="ev-tag">{label(b, now)}</span>
            <b>{price(b.amount)}</b>
          </div>
          <h2>{b.title}</h2>
          <When event={b} />
          <div className="ug-row">
            <b>
              {b.qty} × {b.tier}
            </b>
            <ArrowRight size={18} />
          </div>
        </a>
      ))}
      <Pager {...props} />
    </div>
  );
}

function Pending({ booking: b, now }) {
  const [time, set] = useState(now),
    { run, busy, error } = useAction();
  const seconds = Math.max(0, Math.ceil((Number(b.expires) - time) / 1000));
  const url = "?id=" + b.booking;
  const [message, notice] = useState("");
  async function refresh() {
    const result = await api("status" + url);
    if (result.state !== "pending") location.reload();
    else notice("Waiting for payment confirmation.");
  }
  useEffect(() => {
    let stopped = false,
      timeout;
    const ticker = setInterval(() => set(Date.now()), 1000);
    async function poll() {
      try {
        await refresh();
      } catch {
        notice("Couldn’t reach the provider. Check again shortly.");
      }
      if (!stopped && Date.now() < Number(b.expires) + 10000)
        timeout = setTimeout(poll, 3000);
    }
    timeout = setTimeout(poll, 1500);
    return () => {
      stopped = true;
      clearInterval(ticker);
      clearTimeout(timeout);
    };
  }, [b.booking]);
  return (
    <div className="ug-card ug-stack">
      <Mode mode={b.mode} />
      {seconds ? (
        <>
          <h2>
            {b.network === "kacyber"
              ? "Waiting for KaCyberPay"
              : "Confirm on your phone"}
          </h2>
          <strong>
            <Clock size={19} /> Held for {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")}
          </strong>
          {b.network === "kacyber" ? (
            <ResumeCheckout id={b.booking} amount={b.amount} />
          ) : (
            <p>
              Approve {price(b.amount)} on your Mobile Money handset. Keep your
              PIN private.
            </p>
          )}
        </>
      ) : (
        <p>
          The reservation expired. Do not approve this payment. Late payments go
          to the refund queue.
        </p>
      )}
      {b.mode === "local" && (
        <div className="ug-row">
          {[true, false].map((approve) => (
            <button
              key={String(approve)}
              disabled={busy}
              className="ug-link"
              onClick={() =>
                run(async () => {
                  await api("simulate" + url, { approve });
                  location.reload();
                })
              }
            >
              Simulate {approve ? "approval" : "decline"}
            </button>
          ))}
        </div>
      )}
      {error}
      <span role="status">{message}</span>
      <button className="ug-link" disabled={busy} onClick={() => run(refresh)}>
        Check payment
      </button>
    </div>
  );
}
export function Receipt({ booking: b, now }) {
  return (
    <div className="ev-reader ev-flow">
      <div className="ug-row">
        <span className="ev-tag">{label(b, now)}</span>
        <strong>{price(b.amount)}</strong>
      </div>
      <h1>{b.title}</h1>
      <When event={b} />
      <p>
        {b.qty} × {b.tier} · Booking {b.booking}
      </p>
      {b.status === "pending" && <Pending booking={b} now={now} />}
      {b.status === "confirmed" ? (
        <>
          {b.mode !== "free" && <Mode mode={b.mode} />}
          <div className="ug-row">
            <a href={"/api/events/pdf?id=" + b.booking} className="ak-cta">
              <Download size={18} />
              Download PDF
            </a>
            <small>Save before travelling to the venue.</small>
          </div>
          {b.passes.map((pass, i) => (
            <article key={pass.id} className="ev-pass">
              <header>
                <h3>{pass.attendee}</h3>
                <span>
                  {b.tier} · {i + 1} / {b.qty}
                </span>
              </header>
              {pass.checked ? (
                <p>
                  <CheckCircle2 />
                  Admitted {eventTime(pass.checked)} EAT
                </p>
              ) : (
                <>
                  <img
                    width="235"
                    height="235"
                    alt={"Entry code for " + pass.attendee}
                    src={"/api/events/qr?id=" + b.booking + "&pass=" + pass.id}
                  />
                  <code>{pass.code.match(/.{4}/g).join(" ")}</code>
                  <p>One entry only · Keep your code private</p>
                </>
              )}
            </article>
          ))}
        </>
      ) : (
        <p role="status">
          {
            {
              failed: "Payment failed. No tickets were issued.",
              cancelled: "This reservation is cancelled.",
              refunding:
                "Your tickets are void. A full refund is pending to your original payment method.",
              refunded: "The full refund was confirmed.",
              review:
                "The provider could not confirm your refund. Contact the organizer with the booking number.",
            }[b.status]
          }
        </p>
      )}
      <div className="ug-row">
        <a href={"/events/" + b.id} className="ug-link">
          View event
        </a>
        <a
          className="ug-link"
          href={
            "mailto:" +
            b.contact +
            "?subject=" +
            encodeURIComponent("Booking " + b.booking)
          }
        >
          Contact organizer
        </a>
      </div>
    </div>
  );
}
