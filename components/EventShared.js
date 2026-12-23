import {
  ArrowRight,
  ArrowLeft,
  MapPin,
  CalendarDays,
  Search,
} from "lucide-react";
import { eventTime } from "../lib/event-format";
import { ugx } from "../lib/market";

export async function api(action, body) {
  const res = await fetch(
    "/api/events/" + action,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await res
    .json()
    .catch(() => ({ error: "Check your connection and try again." }));
  if (!res.ok || data.error)
    throw Object.assign(Error(data.error || "Try again."), {
      status: res.status,
    });
  return data;
}
export const price = (amount) =>
  Number(amount) === 0 ? "Free" : ugx(Number(amount));
export function Banner({ event }) {
  return (
    <div className={"ev-image" + (!event.cover ? " no-cover" : "")}>
      <img
        alt=""
        referrerPolicy="no-referrer"
        src={event.cover || "/images/event-pass.svg"}
        onError={(e) => {
          e.currentTarget.onerror = null;
          if (!e.currentTarget.src.endsWith("/images/event-pass.svg"))
            e.currentTarget.src = "/images/event-pass.svg";
        }}
      />
    </div>
  );
}
export function When({ event }) {
  const sameDay =
    eventTime(event.starts, "day") === eventTime(event.ends, "day");
  return (
    <div className="ev-meta">
      <span>
        <CalendarDays size={17} />
        {eventTime(event.starts)} –{" "}
        {eventTime(event.ends, sameDay ? "time" : "short")} EAT
      </span>
      <span>
        <MapPin size={17} />
        {event.venue}
      </span>
    </div>
  );
}
export function SearchBox({ search, filter, placeholder }) {
  return (
    <form className="ev-search" method="get">
      <Search size={20} />
      <input
        type="search"
        name="q"
        defaultValue={search}
        aria-label={placeholder}
        placeholder={placeholder}
      />
      {filter && <input type="hidden" name="filter" value={filter} />}
      <button>Search</button>
    </form>
  );
}
export function Pager({ page, more, filter, search }) {
  const link = (n) => "?" + new URLSearchParams({ page: n, q: search, filter });
  return page > 1 || more ? (
    <div className="ug-row">
      {page > 1 && (
        <a className="ug-link" href={link(page - 1)}>
          <ArrowLeft size={17} /> Previous
        </a>
      )}
      {more && (
        <a className="ug-link" href={link(page + 1)}>
          Next <ArrowRight size={17} />
        </a>
      )}
    </div>
  ) : null;
}
