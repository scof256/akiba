import { Header, Footer } from "../components/Marketplace";
import { useAction } from "../components/Uganda";
import { member } from "../lib/db";
import { canReview } from "../lib/review";
import { requestsFor } from "../lib/support";
import { eventTime } from "../lib/event-format";
import Head from "next/head";

export async function getServerSideProps({ req, res, query }) {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await member(req);
  if (!user)
    return {
      redirect: { destination: "/login?next=/support", permanent: false },
    };
  const queue = query.queue === "1",
    reviewer = canReview(user);
  if (queue && !reviewer) return { notFound: true };
  return {
    props: {
      user,
      reviewer,
      queue,
      premium: query.topic === "Premium",
      sent: typeof query.sent === "string" ? query.sent : "",
      rows: await requestsFor(user, queue),
    },
  };
}

function RequestForm({ id, premium }) {
  const { busy, error, run } = useAction();
  function submit(e) {
    e.preventDefault();
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      const r = await fetch("/api/v1/support", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...fields,
          action: id ? "reply" : "create",
          id,
        }),
      });
      const data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not save the request.");
      if (id) location.reload();
      else location.assign("/support?sent=" + data.id + "#request-" + data.id);
    });
  }
  return (
    <form className="ug-card ug-stack" onSubmit={submit}>
      {id ? (
        <label>
          Reply to vendor
          <textarea name="reply" required rows={4} maxLength={3000} />
        </label>
      ) : (
        <>
          <h2>New support request</h2>
          <label>
            Topic
            <select
              name="topic"
              defaultValue={premium ? "Premium" : "Products"}
            >
              {[
                "Products",
                "Events",
                "Payments",
                "Premium",
                "Account",
                "Other",
              ].map((topic) => (
                <option key={topic}>{topic}</option>
              ))}
            </select>
          </label>
          <label>
            Subject
            <input
              name="subject"
              required
              maxLength={120}
              defaultValue={premium ? "Premium promotion enquiry" : ""}
            />
          </label>
          <label>
            How can we help?
            <textarea name="message" required rows={4} maxLength={3000} />
          </label>
          <small>
            Include the product, event or order reference. Keep passwords, PINs
            and verification codes private.
          </small>
        </>
      )}
      {error}
      <button type="submit" className="ak-cta" disabled={busy}>
        {busy ? "Saving…" : id ? "Reply and close" : "Submit request"}
      </button>
    </form>
  );
}
export default function Support({
  user,
  reviewer,
  queue,
  rows,
  premium,
  sent,
}) {
  return (
    <div className="akiba">
      <Head>
        <title>Vendor support | AKIBA</title>
      </Head>
      <Header user={user} reviewer={reviewer} view="support" />
      <main className="ak-wrap ug-page ug-stack ak-support">
        <div className="ug-row">
          <a className="ug-link" href="/dashboard">
            ← Vendor dashboard
          </a>
          {reviewer && (
            <a
              className="ug-link"
              href={queue ? "/support" : "/support?queue=1"}
            >
              {queue ? "My requests" : "Support inbox"}
            </a>
          )}
        </div>
        <h1>{queue ? "Support inbox" : "Vendor support"}</h1>
        {!queue && (
          <>
            <p>
              Signed in as {user.email}. Check this page for replies from AKIBA.
            </p>
            <RequestForm premium={premium} />
            <h2>My requests</h2>
          </>
        )}
        {!rows.length && (
          <p>
            {queue
              ? "No requests awaiting a reply."
              : "You have no support requests yet."}
          </p>
        )}
        {rows.map((row) => (
          <article
            className="ug-card ug-stack"
            key={row.id}
            id={"request-" + row.id}
          >
            {sent === row.id && (
              <p role="status" className="ug-note">
                Request submitted. Check here for a reply.
              </p>
            )}
            <div className="ug-row">
              <strong>
                {row.topic} · {row.answered ? "Answered" : "Open"}
              </strong>
              <small>{eventTime(row.created)} EAT</small>
            </div>
            <h3>{row.subject}</h3>
            <small>
              #{row.id.slice(0, 8)} {queue && row.email}
            </small>
            <p>{row.message}</p>
            {row.reply && (
              <div className="ug-note">
                <b>AKIBA support · {eventTime(row.answered)} EAT</b>
                <p>{row.reply}</p>
              </div>
            )}
            {queue && <RequestForm id={row.id} />}
          </article>
        ))}
      </main>
      <Footer />
    </div>
  );
}
