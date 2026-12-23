import { useEffect, useState, useRef } from "react";
import { Button } from "@openuidev/react-ui/Button";
import {
  ScanLine,
  ArrowRight,
  Plus,
  Download,
  Camera,
  CheckCircle2,
} from "lucide-react";
import { Share, useAction } from "./Uganda";
import { api, price, When, Pager, SearchBox } from "./EventShared";
import { eventTime, localInput, saleState } from "../lib/event-format";

async function encodePhoto(file) {
  if (!file?.size) return;
  if (file.size > 12 * 1024 * 1024) throw Error("Choose a photo under 12 MB.");
  const photo = await createImageBitmap(file).catch(() => {
    throw Error("Use a JPG, PNG or WebP image.");
  });
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const scale = Math.max(1200 / photo.width, 630 / photo.height);
  const width = photo.width * scale,
    height = photo.height * scale;
  canvas
    .getContext("2d")
    .drawImage(photo, (1200 - width) / 2, (630 - height) / 2, width, height);
  photo.close();
  return canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
}

export function EventEditor({ event: e, wallet, user, now }) {
  const [types, setTypes] = useState(
    e?.types || [{ name: "General admission", capacity: 100, price: 0 }],
  );
  const { run, error, busy } = useAction();
  function change(i, values) {
    setTypes(types.map((t, n) => (i === n ? { ...t, ...values } : t)));
  }
  function submit(evt) {
    evt.preventDefault();
    const { flyer, ...body } = Object.fromEntries(
      new FormData(evt.currentTarget),
    );
    const publish = evt.nativeEvent.submitter?.value === "publish";
    run(async () => {
      const { id } = await api("save", {
        ...body,
        flyer: await encodePhoto(flyer),
        keepImage: body.remove !== "on",
        id: e?.id,
        capacity: Number(body.capacity),
        publish,
        types: types.map((t) => ({
          name: t.name,
          price: Number(t.price),
          capacity: Number(t.capacity),
        })),
      });
      location.assign("/events/" + id + "/manage");
    });
  }
  const inputTime = (field, label, required = true) => (
    <label>
      {label}
      <input
        required={required}
        name={field}
        type="datetime-local"
        defaultValue={e ? localInput(e[field]) : ""}
      />
    </label>
  );
  return (
    <form onSubmit={submit} className="ev-reader ug-stack">
      <h1>{e ? "Edit event" : "Create an event"}</h1>
      <p>
        Start with a draft or open ticket sales. Dates and times use East Africa
        Time (UTC+3).
      </p>
      <section className="ug-card ug-stack">
        <h2>Event details</h2>
        <label>
          Event title
          <input
            name="title"
            placeholder="Kampala creators night"
            defaultValue={e?.title}
            maxLength={110}
            required
          />
        </label>
        <div className="ug-fields">
          <label>
            Organizer
            <input
              name="organizer"
              defaultValue={e?.organizer || wallet?.display_name}
              required
              maxLength={80}
            />
          </label>
          <label>
            Public contact email
            <input
              name="contact"
              type="email"
              defaultValue={e?.contact || user.email}
              required
            />
          </label>
        </div>
        <label>
          Venue and address
          <input
            name="venue"
            defaultValue={e?.venue}
            required
            maxLength={220}
          />
        </label>
        <label>
          Description and refund policy
          <textarea
            name="description"
            defaultValue={e?.description}
            required
            rows={5}
            maxLength={4000}
          />
        </label>
        <label>
          Cover photo (optional)
          <input
            type="file"
            name="flyer"
            accept="image/jpeg,image/png,image/webp"
          />
        </label>
        <small>
          Use a landscape photo under 12 MB. The center will be cropped to 1200
          × 630.
        </small>
        {e?.cover?.startsWith("/") && (
          <>
            <div className="ev-image">
              <img src={e.cover} alt="Current event cover" />
            </div>
            <label className="ak-option">
              <input type="checkbox" name="remove" /> Remove current photo
            </label>
          </>
        )}
        <label>
          Or link a cover image
          <input
            type="url"
            name="cover"
            placeholder="https://"
            defaultValue={e?.cover?.startsWith("/") ? "" : e?.cover}
          />
        </label>
        <div className="ug-fields">
          {inputTime("starts", "Starts")}
          {inputTime("ends", "Ends")}
        </div>
        <div className="ug-fields">
          {inputTime("opens", "Sales open (default now)", false)}
          {inputTime("closes", "Sales close (default at start)", false)}
        </div>
      </section>
      <section className="ug-card ug-stack">
        <h2>Ticket inventory</h2>
        <label>
          Total venue capacity
          <input
            type="number"
            name="capacity"
            min="1"
            max="100000"
            defaultValue={e?.capacity || 100}
            required
          />
        </label>
        <p>
          Every ticket draws from the venue capacity and its own limit. Use zero
          for free entry. Buyers can book up to ten places.
        </p>
        <div className="ug-row">
          {["General", "VIP", "Student", "Online"].map((name) => (
            <button
              type="button"
              key={name}
              disabled={
                types.length >= 12 || types.some((t) => t.name === name)
              }
              onClick={() =>
                setTypes([...types, { name, capacity: 25, price: 0 }])
              }
            >
              + {name}
            </button>
          ))}
        </div>
        {types.map((t, i) => (
          <div key={i} className="ev-type">
            <label>
              Ticket type
              <input
                value={t.name}
                maxLength={48}
                required
                onChange={(ev) => change(i, { name: ev.target.value })}
              />
            </label>
            <label>
              Price · UGX
              <input
                type="number"
                value={t.price}
                min="0"
                max="10000000"
                required
                onChange={(ev) => change(i, { price: ev.target.value })}
              />
            </label>
            <label>
              Limit
              <input
                type="number"
                value={t.capacity}
                min="1"
                max="100000"
                required
                onChange={(ev) => change(i, { capacity: ev.target.value })}
              />
            </label>
            {types.length > 1 && (
              <button
                className="ug-link"
                type="button"
                onClick={() => setTypes(types.filter((_, n) => i !== n))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        {types.length < 12 && (
          <button
            className="ug-link"
            type="button"
            onClick={() =>
              setTypes([...types, { name: "", price: 0, capacity: 25 }])
            }
          >
            <Plus size={18} /> Add ticket type
          </button>
        )}
      </section>
      {types.some((t) => Number(t.price) > 0) && (
        <div className="ug-note">
          {!wallet && (
            <a href="/wallet" className="ug-link">
              Connect a wallet before publishing →
            </a>
          )}
          Paid tickets start at UGX 1,000. You receive 90% of sales. Earnings
          become available after seven days and once the event ends.
        </div>
      )}
      <p>
        Once the first reservation is made, event details and prices are locked.
        Sales can be paused at any time.
      </p>
      {error}
      <div className="ug-row">
        <button className="ug-link" value="draft" type="submit" disabled={busy}>
          Save draft
        </button>
        <Button type="submit" value="publish" disabled={busy}>
          {busy ? "Saving…" : "Publish event"}
        </Button>
      </div>
    </form>
  );
}

export function ManageList(props) {
  return (
    <div className="ev-reader ev-flow">
      <div className="ug-row">
        <h1>Manage events</h1>
        <a href="/events/new" className="ak-cta">
          <Plus size={16} />
          Create event
        </a>
      </div>
      {!props.rows.length && (
        <div className="ev-empty">
          <h2>No events to manage yet</h2>
          <p>
            List a free gathering or sell tickets with Mobile Money. Events
            you’re staffing appear here too.
          </p>
        </div>
      )}
      {props.rows.map((e) => (
        <a
          className="ug-card ug-stack"
          key={e.id}
          href={"/events/" + e.id + (e.mine ? "/manage" : "/door")}
        >
          <div className="ug-row">
            <span className="ev-tag">
              {e.mine ? saleState(e, props.now) : "Door staff"}
            </span>
            <b>
              {e.sold} / {e.capacity} booked
            </b>
          </div>
          <h2>{e.title}</h2>
          <When event={e} />
          <span className="ug-link">
            {e.mine ? "Dashboard" : "Open check-in"}
            <ArrowRight size={17} />
          </span>
        </a>
      ))}
      <Pager {...props} />
    </div>
  );
}

function BookingRow({ b, now, cancel, ends }) {
  const [open, setOpen] = useState(false);
  const expired = b.status === "pending" && Number(b.expires) <= now;
  return (
    <article className="ev-order">
      <button
        className="ug-row"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        <b>{b.email}</b>
        <span>
          {b.qty} × {b.tier}
        </span>
        <span className="ev-tag">{expired ? "hold expired" : b.status}</span>
        <span>{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="ev-flow">
          <p>
            {price(b.amount)} · {eventTime(b.created)} EAT · {b.mode}
            <br />
            {b.booking}
          </p>
          {b.refund_id && <p>Refund · {b.refund_id}</p>}
          <p>
            {JSON.parse(b.names).join(", ")} · {b.admitted} admitted
          </p>
          {b.status === "review" && (
            <div role="alert">
              Refund failed. Review the reference with the payment provider.
            </div>
          )}
          {b.status === "confirmed" && now < ends && !Number(b.admitted) && (
            <button className="ev-danger" onClick={() => cancel(b)}>
              {b.amount ? "Refund entire booking" : "Cancel booking"}
            </button>
          )}
        </div>
      )}
    </article>
  );
}
export function Organizer(props) {
  const { event: e, locked, origin, now, stats, staff, rows, gross } = props;
  const { run, busy, error } = useAction();
  const path = "/events/" + e.id;
  function submit(action, params = {}, route = "manage") {
    run(async () => {
      await api(route, { action, id: e.id, event: e.id, ...params });
      location.reload();
    });
  }
  function cancel(b) {
    if (
      window.confirm(
        b
          ? "Void all tickets in this order and refund any payment?"
          : "Cancel the event, invalidate all tickets and refund all paid bookings? This cannot be undone.",
      )
    )
      submit(
        b ? "cancelOrder" : "cancelEvent",
        { booking: b?.booking },
        "cancel",
      );
  }
  return (
    <div className="ev-flow">
      <div className="ug-row">
        <span className="ev-tag">{saleState(e, now)}</span>
        <a className="ug-link" href={path}>
          View event <ArrowRight size={16} />
        </a>
      </div>
      <h1>{e.title}</h1>
      <When event={e} />
      {e.state !== "draft" && e.state !== "cancelled" && (
        <Share title={e.title} path={path} origin={origin} />
      )}
      {props.mine && (
        <form
          className="ug-stack ug-card"
          onSubmit={(ev) => {
            ev.preventDefault();
            const fields = Object.fromEntries(new FormData(ev.currentTarget));
            run(async () => {
              const r = await fetch("/api/v1/replay", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ...fields, event: e.id }),
              });
              if (!r.ok) throw Error((await r.json()).error);
              location.reload();
            });
          }}
        >
          <h2>After the event</h2>
          <small>
            Only confirmed attendees see these links after the event ends.
          </small>
          {["recording", "slides"].map((k) => (
            <label key={k}>
              {k === "slides" ? "Slide deck" : "Recording"}
              <input
                name={k}
                type="url"
                placeholder="https://"
                defaultValue={props.replay?.[k]}
              />
            </label>
          ))}
          <button disabled={busy} className="ak-cta">
            Save resources
          </button>
        </form>
      )}
      <div className="ev-metrics">
        {[
          ["Tickets booked", stats.sold + " / " + e.capacity],
          ["Checked in", stats.admitted],
          ["Gross sales", "UGX " + gross.toLocaleString("en-US")],
        ].map(([label, n]) => (
          <div key={label}>
            {label}
            <h2>{n}</h2>
          </div>
        ))}
      </div>
      <div className="ug-row">
        <a className="ak-cta" href={path + "/door"}>
          <ScanLine />
          Check in guests
        </a>
        <a className="ug-link" href={"/api/events/attendees?id=" + e.id}>
          <Download size={18} />
          Guest list CSV
        </a>
        <a href="/wallet" className="ug-link">
          Payouts →
        </a>
      </div>
      {error && <div className="ev-alert">{error}</div>}
      <div className="ev-columns">
        <div className="ev-flow">
          <h2>Bookings</h2>
          <SearchBox
            search={props.search}
            placeholder="Name, email or reference"
          />
          {!rows.length && <p>No matching bookings.</p>}
          {rows.map((b) => (
            <BookingRow ends={e.ends} key={b.booking} {...{ b, now, cancel }} />
          ))}
          <Pager {...props} />
        </div>
        <div className="ev-flow">
          <section className="ug-card ug-stack">
            <h2>Sales</h2>
            {e.types.map((t) => (
              <div key={t.id}>
                <b>
                  {t.name} · {price(t.price)}
                </b>
                <p>
                  {t.sold} sold · {t.held} held · {t.remaining} available
                </p>
              </div>
            ))}
            {!locked && e.state !== "cancelled" && (
              <a className="ug-link" href={path + "/edit"}>
                Edit event
              </a>
            )}
            {e.state !== "cancelled" && now < e.closes && (
              <button
                className="ug-link"
                disabled={busy}
                onClick={() =>
                  submit(e.state === "published" ? "pause" : "publish")
                }
              >
                {e.state === "published"
                  ? "Pause sales"
                  : e.state === "draft"
                    ? "Publish event"
                    : "Resume sales"}
              </button>
            )}
            {e.state !== "cancelled" && now < e.starts && (
              <button
                className="ev-danger"
                disabled={busy}
                onClick={() => cancel()}
              >
                Cancel event
              </button>
            )}
          </section>
          <form
            className="ug-card ug-stack"
            onSubmit={(ev) => {
              ev.preventDefault();
              submit("staff", {
                email: new FormData(ev.currentTarget).get("email"),
              });
            }}
          >
            <h2>Door staff</h2>
            <p>
              Give a verified account access to scanning only. Staff can find
              the event under Manage.
            </p>
            <label>
              Staff email
              <input type="email" name="email" required />
            </label>
            <Button type="submit" disabled={busy}>
              Grant access
            </Button>
            {staff.map((s) => (
              <div key={s.email} className="ug-row">
                {s.email}
                <button
                  type="button"
                  className="ev-danger"
                  onClick={() => submit("remove", s)}
                >
                  Remove
                </button>
              </div>
            ))}
          </form>
          {error}
        </div>
      </div>
    </div>
  );
}

function Scanner({ onRead, onError }) {
  const video = useRef(null);
  useEffect(() => {
    let stopped = false,
      stream,
      timer;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    async function scan() {
      try {
        const { default: decode } = await import("jsqr");
        if (stopped) return;
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (stopped) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        video.current.srcObject = stream;
        await video.current.play();
        function frame() {
          if (stopped) return;
          const v = video.current;
          if (v.readyState >= 2 && v.videoWidth) {
            const scale = Math.min(
              1,
              700 / Math.max(v.videoWidth, v.videoHeight),
            );
            canvas.width = v.videoWidth * scale;
            canvas.height = v.videoHeight * scale;
            context.drawImage(v, 0, 0, canvas.width, canvas.height);
            const image = context.getImageData(
              0,
              0,
              canvas.width,
              canvas.height,
            );
            const found = decode(image.data, image.width, image.height, {
              inversionAttempts: "dontInvert",
            });
            if (found) {
              onRead(found.data);
              return;
            }
          }
          timer = setTimeout(frame, 160);
        }
        frame();
      } catch {
        if (!stopped) onError();
      }
    }
    scan();
    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return <video className="ev-video" playsInline muted ref={video} />;
}
export function Door({ event: e, stats: initial }) {
  const [stats, setStats] = useState(initial),
    [camera, setCamera] = useState(false),
    [result, setResult] = useState(null),
    [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  useEffect(() => {
    const timer = setInterval(
      () =>
        api("stats?id=" + e.id)
          .then(setStats)
          .catch(() => {}),
      15000,
    );
    return () => clearInterval(timer);
  }, [e.id]);
  async function admit(code) {
    if (inFlight.current) return;
    inFlight.current = true;
    setCamera(false);
    setResult(null);
    setBusy(true);
    try {
      const pass = await api("checkin", { id: e.id, code });
      setResult({ ok: true, message: pass.attendee + " · " + pass.tier });
      api("stats?id=" + e.id)
        .then(setStats)
        .catch(() => {});
    } catch (err) {
      setResult({
        ok: false,
        message:
          err.status === 409 ? "409 Conflict · " + err.message : err.message,
      });
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  return (
    <div className="ev-reader ev-flow">
      <span className="ev-tag">Door check-in</span>
      <h1>{e.title}</h1>
      <When event={e} />
      <h2>
        {stats.admitted} of {stats.sold} admitted
      </h2>
      <p>
        Opens four hours before the event. Scanning admits one guest
        immediately. An internet connection is required.
      </p>
      {result && (
        <div
          role="status"
          className={"ev-result " + (result.ok ? "ok" : "stop")}
        >
          <h2>
            {result.ok ? (
              <>
                <CheckCircle2 /> Admit one
              </>
            ) : (
              "Do not admit"
            )}
          </h2>
          {result.message}
        </div>
      )}
      {camera && (
        <Scanner
          onRead={admit}
          onError={() => {
            setCamera(false);
            setResult({
              message:
                "Camera unavailable. Check permissions or enter the ticket code.",
            });
          }}
        />
      )}
      <button
        className="ak-cta"
        disabled={busy}
        onClick={() => {
          setResult(null);
          setCamera(!camera);
        }}
      >
        <Camera size={19} />
        {busy ? "Checking…" : camera ? "Stop camera" : "Scan ticket"}
      </button>
      <form
        className="ug-card ug-stack"
        onSubmit={(ev) => {
          ev.preventDefault();
          admit(ev.currentTarget.elements.code.value);
          ev.currentTarget.reset();
        }}
      >
        <label>
          Manual ticket code
          <input name="code" autoComplete="off" required maxLength={64} />
        </label>
        <Button type="submit" disabled={busy}>
          Check in
        </Button>
      </form>
    </div>
  );
}
