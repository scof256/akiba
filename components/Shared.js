import { EmptyCollection } from "./PageIntro";
import { Button } from "@openuidev/react-ui/Button";
import { ugx } from "../lib/market";
import { money } from "../lib/price";
export function Form({ action, fields = {}, label, children, ...props }) {
  return (
    <form action={"/api/" + action} method="post" {...props}>
      {Object.entries(fields).map(([key, value]) => (
        <input type="hidden" key={key} name={key} value={value || ""} />
      ))}
      {children}
      {label && <Button type="submit">{label}</Button>}
    </form>
  );
}
export function Cards({ rows, wishlist = false, referrer = "" }) {
  return (
    <div className="cards">
      {!rows.length &&
        (wishlist ? (
          <EmptyCollection
            title="Your wishlist is empty"
            description="Save a product from its page to add it here."
          />
        ) : (
          <p>No matching products.</p>
        ))}
      {rows.map((p, i) => (
        <article className="panel" key={p.id}>
          <a
            className="cover"
            href={
              "/l/" +
              p.id +
              (referrer ? "?ref=" + encodeURIComponent(referrer) : "")
            }
            style={{
              background: ["#ffe4bb", "#dff2e9", "#f0eafc", "#e1effa"][i % 4],
            }}
          >
            {p.cover ? <img alt={p.title} src={p.cover} /> : p.title}
          </a>
          <div className="p-5 grid gap-3">
            <h3 className="text-xl">{p.title}</h3>
            <p>{p.description.slice(0, 160)}</p>
            <a href={"/creator/" + p.owner}>{p.creator || "View creator"}</a>
            <div className="flex items-center justify-between">
              <span className="price">
                {!p.price ? "Free" : p.slug ? ugx(p.price) : money(p.price)}
                {p.kind === "membership" ? "/mo" : ""}
              </span>
              {!!p.published && (
                <a
                  href={
                    "/l/" +
                    p.id +
                    (referrer ? "?ref=" + encodeURIComponent(referrer) : "")
                  }
                >
                  View product
                </a>
              )}
            </div>
            {wishlist && (
              <Form
                action="wishlist"
                fields={{ id: p.id, remove: 1 }}
                label="Remove"
              />
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
export const date = (value) =>
  new Date(Number(value)).toISOString().slice(0, 10);
