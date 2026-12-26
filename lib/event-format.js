export const maxTickets = 10;
export const holdMs = 10 * 60000;
export const gateWindow = 4 * 3600000;
export function eventTime(ms, style = "short") {
  const options =
    style === "day"
      ? { weekday: "short", day: "numeric", month: "short" }
      : style === "time"
        ? { hour: "numeric", minute: "2-digit" }
        : {
            weekday: "short",
            day: "numeric",
            month: "short",
            year: "numeric",
            hour: "numeric",
            minute: "2-digit",
          };
  return new Intl.DateTimeFormat("en-UG", {
    timeZone: "Africa/Kampala",
    ...options,
  }).format(Number(ms));
}
export function localInput(ms) {
  // Uganda uses UTC+3 year round.
  return new Date(Number(ms) + 10800000).toISOString().slice(0, 16);
}
export function saleState(event, now) {
  if (event.state !== "published") return event.state;
  if (now >= event.ends) return "ended";
  if (now >= event.closes) return "sales closed";
  if (now < event.opens) return "upcoming";
  if (!event.remaining) return "sold out";
  const paidOnly =
    event.paidOnly ?? !event.types?.some((t) => !t.price && t.remaining);
  return event.paidReady === false && paidOnly
    ? "paid tickets paused"
    : "on sale";
}
