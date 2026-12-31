import { useState } from "react";
import {
  FileText,
  Pencil,
  EyeOff,
  RotateCcw,
  Trash2,
  ExternalLink,
  Search,
  ArrowLeft,
  Globe,
} from "lucide-react";
import { ugx } from "../lib/market";
import { money } from "../lib/price";
import { EmptyCollection } from "./PageIntro";

async function change(id, action, fields = {}) {
  const publish = action === "publish";
  const response = await fetch(
    "/api/v1/" + (publish ? "visibility" : "manage-product"),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        publish ? { id, publish: true } : { id, action, ...fields },
      ),
    },
  );
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok)
    throw Error(result.error || "Could not save the change. Please try again.");
}

export function ProductManager({ rows, deleted, canSell }) {
  const [items, setItems] = useState(rows);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState("");
  const visible = items.filter(
    (p) =>
      (!filter || (filter === "published") === !!p.published) &&
      p.title.toLowerCase().includes(query.trim().toLowerCase()),
  );
  async function act(p, action) {
    if (busy) return;
    const prompt = {
      delete:
        "Move “" +
        p.title +
        "” to Deleted? This stops new sales. Existing purchases and subscriptions stay in place. You can restore it as a private product.",
      unpublish:
        "Take “" +
        p.title +
        "” off the storefront? Existing buyers keep access.",
      publish: "Publish “" + p.title + "” at the listed prices?",
    }[action];
    if (prompt && !window.confirm(prompt)) return;
    setError(null);
    setNotice("");
    setBusy(p.id);
    try {
      await change(p.id, action);
      if (action === "delete" || action === "restore") {
        setItems(items.filter((row) => row.id !== p.id));
        setNotice(
          p.title +
            (action === "restore"
              ? " was restored as a private product."
              : " was moved to Deleted."),
        );
      } else {
        setItems(
          items.map((row) =>
            row.id === p.id
              ? { ...row, published: action === "publish" ? 1 : 0 }
              : row,
          ),
        );
        setNotice(
          p.title +
            (action === "publish" ? " is now public." : " is now private."),
        );
      }
    } catch (e) {
      setError({ id: p.id, message: e.message });
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="pm" aria-label="Manage products">
      <nav aria-label="Product lists">
        <a href="/products" aria-current={!deleted ? "page" : undefined}>
          My products
        </a>
        <a
          href="/products?status=deleted"
          aria-current={deleted ? "page" : undefined}
        >
          <Trash2 size={16} />
          Deleted
        </a>
      </nav>
      {deleted && (
        <p>Restored products stay private until you publish them again.</p>
      )}
      {!!items.length && (
        <div className="pm-tools">
          <label>
            <Search size={18} />
            <input
              aria-label="Search products"
              placeholder="Search products"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {!deleted && (
            <select
              aria-label="Visibility"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="published">Published</option>
              <option value="private">Private</option>
            </select>
          )}
        </div>
      )}
      {notice && (
        <p className="pm-notice" role="status">
          {notice}
        </p>
      )}
      {!items.length ? (
        <EmptyCollection
          title={deleted ? "No deleted products" : "Create your first product."}
          description={
            deleted
              ? "Products you delete will appear here."
              : "Your drafts and published products will appear here."
          }
          action={null}
        />
      ) : (
        !visible.length && (
          <p role="status">No products match your search or filter.</p>
        )
      )}
      {visible.map((p) => {
        const edit = "/products/" + p.id + "/edit";
        const managed = p.slug && !p.mobile_draft;
        const label = deleted
          ? p.deleted_by === "admin"
            ? "Removed by admin"
            : "Deleted"
          : p.blocked
            ? "On hold"
            : p.published
              ? "Published"
              : managed
                ? "Unpublished"
                : "Draft";
        return (
          <article key={p.id} aria-label={p.title} id={"product-" + p.id}>
            <div className="pm-row">
              <div className="pm-cover">
                {p.cover ? (
                  <img src={p.cover} alt="" loading="lazy" />
                ) : (
                  <FileText size={23} />
                )}
              </div>
              <div className="pm-name">
                <h2>{p.title}</h2>
                <div>
                  <strong>
                    {!p.price ? "Free" : p.slug ? ugx(p.price) : money(p.price)}
                    {p.kind === "membership" ? "/mo" : ""}
                  </strong>
                  <span className={p.published ? "pm-live" : ""}>{label}</span>
                </div>
              </div>
              <div className="pm-actions">
                {p.blocked || p.deleted_by === "admin" ? (
                  <a href="/support">Contact support</a>
                ) : deleted ? (
                  <button disabled={!!busy} onClick={() => act(p, "restore")}>
                    <RotateCcw size={16} />
                    Restore
                  </button>
                ) : (
                  <>
                    {(!managed || canSell) && (
                      <a href={edit}>
                        <Pencil size={16} />
                        {p.published || managed ? "Edit" : "Edit draft"}
                      </a>
                    )}
                    {!!p.published && (
                      <a href={"/l/" + p.id}>
                        <ExternalLink size={16} />
                        View
                      </a>
                    )}
                    {p.published ? (
                      <button
                        disabled={!!busy}
                        onClick={() => act(p, "unpublish")}
                      >
                        <EyeOff size={16} />
                        Unpublish
                      </button>
                    ) : (
                      canSell &&
                      (managed ? (
                        <button
                          disabled={!!busy}
                          onClick={() => act(p, "publish")}
                        >
                          <Globe size={16} />
                          Publish
                        </button>
                      ) : (
                        <a href={edit}>Review &amp; publish</a>
                      ))
                    )}
                    <button
                      className="pm-delete"
                      disabled={!!busy}
                      onClick={() => act(p, "delete")}
                    >
                      <Trash2 size={16} />
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>
            {error?.id === p.id && <p role="alert">{error.message}</p>}
          </article>
        );
      })}
    </section>
  );
}

export function ListingEditor({ product }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const files = Object.values(product.draftFiles);
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    const data = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      await change(product.id, "edit", {
        title: data.get("title"),
        description: data.get("description"),
        prices: files.map(({ tier }, i) => ({
          tier,
          amount: Number(data.get("amount" + i)),
        })),
      });
      location.assign("/products#product-" + product.id);
    } catch (e) {
      setBusy(false);
      setError(e.message);
    }
  }
  return (
    <div className="pm pm-edit">
      <a href="/products">
        <ArrowLeft size={16} /> My products
      </a>
      <h1>Edit product</h1>
      <form className="panel" onSubmit={save}>
        <label>
          Product name
          <input
            name="title"
            required
            maxLength={150}
            defaultValue={product.title}
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            maxLength={4000}
            rows={5}
            defaultValue={product.description}
          />
        </label>
        <h2>Pricing</h2>
        {files.map(({ tier, amount, filename }, i) => (
          <label key={tier}>
            {tier} (UGX)
            <input
              name={"amount" + i}
              type="number"
              required
              inputMode="numeric"
              min={1000}
              max={100000000}
              step={1}
              defaultValue={amount}
            />
            <small>{filename}</small>
          </label>
        ))}
        <p>
          These changes apply to new orders. Existing buyers keep their files
          and original purchase prices.
        </p>
        {error && <p role="alert">{error}</p>}
        <div className="pm-actions">
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          <a href="/products">Cancel</a>
        </div>
      </form>
    </div>
  );
}
