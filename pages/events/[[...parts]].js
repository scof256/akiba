import { loadEvents } from "../../lib/event-pages";
import { Header, Footer } from "../../components/Marketplace";
import ShareHead from "../../components/ShareHead";
import {
  EventList,
  EventDetail,
  MyTickets,
  Receipt,
} from "../../components/Tickets";
import {
  EventEditor,
  Organizer,
  ManageList,
  Door,
} from "../../components/Organizer";

export async function getServerSideProps(ctx) {
  return loadEvents(ctx);
}
const screens = {
  browse: EventList,
  event: EventDetail,
  tickets: MyTickets,
  receipt: Receipt,
  manage: ManageList,
  new: EventEditor,
  edit: EventEditor,
  organizer: Organizer,
  door: Door,
};
const titles = {
  browse: "Events in Uganda",
  tickets: "My tickets",
  receipt: "My booking",
  manage: "Manage events",
  new: "Create event",
  edit: "Edit event",
  organizer: "Event dashboard",
  door: "Check-in",
};
export default function EventPage(props) {
  const { user, view, event, origin, path } = props;
  const Screen = screens[view],
    detail = view === "event";
  const cover = event?.cover?.startsWith("/")
    ? origin + event.cover
    : event?.cover;
  return (
    <div className="akiba">
      <ShareHead
        title={(detail ? event.title : titles[view]) + " | AKIBA"}
        origin={origin}
        path={detail || view === "browse" ? path : null}
        cover={detail ? cover : null}
        description={
          detail
            ? event.venue + " · " + event.description
            : "Find events, book tickets and host your next gathering on AKIBA."
        }
      />
      <Header user={user} view="events" />
      <main className="ak-wrap ev">
        <nav aria-label="Events" className="ev-nav">
          {[
            ["/events", "Explore events", ["browse", "event"]],
            ["/events/tickets", "My tickets", ["tickets", "receipt"]],
            [
              "/events/manage",
              "Manage",
              ["manage", "organizer", "door", "edit"],
            ],
          ].map(([url, label, views]) => (
            <a
              key={url}
              aria-current={views.includes(view) ? "page" : undefined}
              href={url}
            >
              {label}
            </a>
          ))}
          <a href="/events/new">+ Create event</a>
        </nav>
        {user && ["manage", "organizer", "new", "edit"].includes(view) && (
          <div className="ak-vendor-link">
            <a className="ug-link" href="/dashboard">
              ← Vendor dashboard
            </a>
            <small>Signed in as {user.email}</small>
          </div>
        )}
        <Screen {...props} />
      </main>
      <Footer />
    </div>
  );
}
