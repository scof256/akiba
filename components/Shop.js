import DownloadLink from "./DownloadLink";
import { ProductManager, ListingEditor } from "./ProductManager";
import CourseLinks from "./scholar/CourseLinks";
import { EmptyCollection } from "./PageIntro";
import { VerificationNotice } from "./SellerHome";
import { ugx } from "../lib/market";
import ProductEditor from "./ProductEditor";
import { money } from "../lib/price";
import { Cards, Form } from "./Shared";
export default function Shop({
  view,
  id,
  user,
  rows,
  shared = [],
  category,
  search,
  sort,
  code,
  referrer,
  offers = [],
  paid,
  demo,
  archived,
  unavailable,
  messages = [],
  ...props
}) {
  const [p = {}] = rows;
  if (view === "products" || view === "wishlists")
    return (
      <>
        <h1>{view === "products" ? "Products" : "Wishlists"}</h1>
        {view === "products" && (
          <div className="bar pm-bar">
            <a className="btn" href="/products/new">
              New product
            </a>
            <a className="ug-link" href="/scholar/new">
              New LMS course →
            </a>
            {user.canSell ? (
              <a href="/premium">Promote a product →</a>
            ) : (
              <VerificationNotice user={user} />
            )}
          </div>
        )}
        {view === "products" ? (
          <>
            <ProductManager
              rows={rows}
              deleted={props.deleted}
              canSell={user.canSell}
            />
            <CourseLinks courses={props.courses} edit />
          </>
        ) : (
          <Cards rows={rows} wishlist />
        )}
        {!!shared.length && (
          <>
            <h2>Shared with me</h2>
            {shared.map((p) => (
              <div className="row" key={p.id + p.role}>
                {p.title} ·{" "}
                {!p.price ? "Free" : p.slug ? ugx(p.price) : money(p.price)} ·{" "}
                {p.published ? "Published" : "Draft"}
                {!p.slug && p.role === "editor" && (
                  <a href={"/products/" + p.id + "/edit"}>Edit</a>
                )}
              </div>
            ))}
          </>
        )}
      </>
    );
  if (view === "edit" && p.managed)
    return <ListingEditor product={p} key={p.id} />;
  if (view === "edit" || view === "create")
    return (
      <ProductEditor key={p.id || "new"} product={p} user={user} {...props} />
    );
  return (
    <>
      <h1>USD &amp; free orders</h1>
      {!user && (
        <p>
          <a href="/signup?next=/library">Create an account</a> with the same
          email on this device within 30 days to keep your purchases.
        </p>
      )}
      <a href={archived ? "/library" : "/library?archived=1"}>
        {archived ? "All purchases" : "Archived purchases"}
      </a>
      {!rows.length &&
        (archived ? (
          <p className="my-6">No archived purchases.</p>
        ) : (
          <EmptyCollection
            title="No purchases here yet."
            description="Your free downloads and USD purchases will appear here."
          />
        ))}
      {rows.map((r) => (
        <article key={r.receipt} className="panel pad">
          <h2>
            <a href={"/library/purchase/" + r.receipt}>{r.title}</a> {r.variant}
          </h2>
          <div className="whitespace-pre-wrap">
            {r.body.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
              i % 2 ? (
                <a key={i} href={part}>
                  {part}
                </a>
              ) : (
                part
              ),
            )}
          </div>
          {r.file_kind && (
            <DownloadLink
              className="btn"
              href={"/api/download?id=" + r.id}
              title={r.title}
              kind={r.file_kind}
            />
          )}
          <div className="bar">
            <Form
              fields={{ id: r.receipt }}
              action={r.archived ? "unarchive" : "archive"}
              label={r.archived ? "Restore" : "Archive"}
            />
            {!!r.archived && (
              <Form
                fields={{ id: r.receipt }}
                action="delete"
                label="Delete from library"
              />
            )}
            {r.subscription && r.customer && (
              <Form
                action="portal"
                fields={{ id: r.receipt }}
                label="Manage subscription"
              />
            )}
          </div>
        </article>
      ))}
      {messages.map((m, i) => (
        <article key={i} className="panel pad">
          <h2>{m.subject}</h2>
          <p>{m.body}</p>
        </article>
      ))}
    </>
  );
}
