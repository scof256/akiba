import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  BookOpen,
  ChevronDown,
  FileText,
  LockKeyhole,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
} from "lucide-react";
import { EmptyCollection } from "./PageIntro";
import { Pay, CheckoutNotice } from "./Uganda";
import CartForm from "./CartForm";
import { ugx } from "../lib/market";
import { money, unit, total } from "../lib/price";
import { purchasePath, depositFor } from "../lib/uganda";

function Thumb({ item }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="buy-thumb" aria-hidden="true">
      {item.cover && !failed ? (
        <img
          src={item.cover}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <FileText size={27} />
      )}
    </span>
  );
}
function Item({ item, children }) {
  return (
    <div className="buy-item">
      <Thumb item={item} />
      <div className="buy-info">
        <a href={"/l/" + item.id}>{item.title}</a>
        {item.creator && <small>By {item.creator}</small>}
        {children}
      </div>
    </div>
  );
}
function Heading({ title, href, back }) {
  return (
    <>
      <a className="buy-back" href={href}>
        <ArrowLeft size={16} />
        {back}
      </a>
      <div className="buy-heading">
        <h1>{title}</h1>
        <span>
          <ShieldCheck size={17} />
          Secure checkout
        </span>
      </div>
    </>
  );
}
function ProductCheckout({ rows: [item], mobile, mode, user, referrer }) {
  const { previous, selected, fromCart, hosted, methods } = mobile;
  const { tier, amount } = mobile.tiers.find((t) => t.tier === selected);
  const [stage, setStage] = useState(previous ? "payment" : "form");
  const [deposit, setDeposit] = useState(previous?.stage === "deposit");
  const due = deposit ? depositFor(amount) : amount;
  const [payAmount, setPayAmount] = useState(previous?.amount);
  function changeStage(next) {
    if (next === "payment") setPayAmount(due);
    setStage(next);
  }
  const payable = mode !== "disabled" && (hosted || !!item.handle);
  return (
    <>
      <Heading
        title={stage === "payment" ? "Payment status" : "Checkout"}
        back={fromCart ? "Back to cart" : "Back to product"}
        href={fromCart ? "/checkout" : "/l/" + item.id}
      />
      <div className="buy-grid">
        <aside className="buy-summary">
          <h2>Order summary</h2>
          <Item item={item}>
            <small>
              {tier}
              {mobile.kind ? " · " + mobile.kind.toUpperCase() : ""}
            </small>
          </Item>
          {stage !== "payment" &&
            tier === "Premium" &&
            !!mobile.installments && (
              <label className="buy-confirm">
                <input
                  type="checkbox"
                  disabled={stage !== "form"}
                  checked={deposit}
                  onChange={(e) => setDeposit(e.target.checked)}
                />
                <span>
                  Pay 30% for the first page now and{" "}
                  {ugx(amount - depositFor(amount))} later for full access.
                </span>
              </label>
            )}
          <div className="buy-total">
            <span>
              {stage === "payment"
                ? "Payment amount"
                : deposit
                  ? "Due today"
                  : "Total"}
            </span>
            <b>{ugx((stage === "payment" && payAmount) || due)}</b>
          </div>
          <p className="buy-delivery">
            <BookmarkCheck size={17} />
            Digital delivery to your Vault
          </p>
        </aside>
        <section className="buy-card">
          {payable ? (
            <Pay
              product={item.id}
              ownProduct={user?.id === item.owner}
              amount={due}
              onStage={changeStage}
              {...{ tier, deposit, referrer, hosted, methods, mode, previous }}
            />
          ) : (
            <CheckoutNotice
              checkout={mobile.checkout}
              user={user}
              seller={item.owner === user?.id}
            />
          )}
        </section>
      </div>
      {!user && (
        <p className="buy-guest">
          Checking out as a guest? Open your purchase in the Vault on this
          browser for up to 30 days.
        </p>
      )}
    </>
  );
}
function Quantity({ row, fields, setDirty }) {
  const [qty, setQty] = useState(String(row.qty));
  const changed = Number(qty) !== row.qty;
  function change(value) {
    setQty(value);
    setDirty((keys) => {
      const updated = new Set(keys);
      if (Number(value) === row.qty) updated.delete(row);
      else updated.add(row);
      return updated;
    });
  }
  return (
    <CartForm action="quantity" fields={fields} className="buy-quantity">
      <div>
        <button
          type="button"
          disabled={qty <= 1}
          aria-label="Decrease quantity"
          onClick={() => change(String(Number(qty) - 1))}
        >
          <Minus size={15} />
        </button>
        <input
          type="number"
          name="qty"
          value={qty}
          onChange={(e) => change(e.target.value)}
          aria-label="Quantity"
          required
          min="1"
          max="99"
        />
        <button
          type="button"
          aria-label="Increase quantity"
          disabled={qty >= 99}
          onClick={() => change(String(Number(qty) + 1))}
        >
          <Plus size={15} />
        </button>
      </div>
      {changed && (
        <button className="buy-text" type="submit">
          Update
        </button>
      )}
    </CartForm>
  );
}
function Line({ row, direct, multiple, setDirty }) {
  const fields = { id: row.id, variant: row.variant };
  const missing = row.slug && !row.tier_amount;
  const price = row.slug
    ? ugx(row.tier_amount || 0)
    : unit(row)
      ? money(unit(row) * row.qty)
      : "Free";
  return (
    <article className="buy-line">
      <Item item={row}>
        {row.variant && <small>{row.variant}</small>}
        {row.percent > 0 && (
          <small className="buy-saving">{row.percent}% off</small>
        )}
        <b>
          {missing ? "Unavailable" : price}
          {row.kind === "membership" && " / month"}
        </b>
      </Item>
      {!direct && (
        <div className="buy-controls">
          {!row.slug && row.kind !== "membership" && (
            <Quantity row={row} fields={fields} setDirty={setDirty} />
          )}
          <CartForm action="remove" fields={fields}>
            <button
              type="submit"
              className="buy-remove"
              aria-label={"Remove " + row.title}
            >
              <Trash2 size={16} />
              Remove
            </button>
          </CartForm>
          {multiple && row.slug && !missing && (
            <a
              className="buy-text"
              href={purchasePath(row.id, row.variant, row.referrer, true)}
            >
              Check out <ArrowRight size={16} />
            </a>
          )}
        </div>
      )}
    </article>
  );
}
function UsdSummary({ rows, id, user, demo, paid, dirty }) {
  const [item] = rows;
  const amount = total(rows),
    subtotal = rows.reduce((a, r) => a + r.price * r.qty, 0);
  const login =
    "/login?next=/checkout" + (id ? "&product=" + encodeURIComponent(id) : "");
  const recurring = item.kind === "membership";
  const code = rows.find((row) => row.code && row.code !== ":CODE")?.code || "";
  return (
    <section className="buy-summary">
      <h2>{amount ? "Order summary" : "Free downloads"}</h2>
      {!id && subtotal > 0 && (
        <details className="buy-coupon" open={!!code}>
          <summary>
            <Tag size={16} />
            Discount code
            <ChevronDown size={17} />
          </summary>
          <CartForm action="coupon">
            <input
              name="code"
              aria-label="Discount code"
              placeholder="Enter code"
              defaultValue={code}
            />
            <button className="buy-secondary">Apply</button>
          </CartForm>
        </details>
      )}
      {subtotal > amount && (
        <>
          <div className="buy-row">
            Subtotal <span>{money(subtotal)}</span>
          </div>
          <div className="buy-row buy-saving">
            Discount <span>−{money(subtotal - amount)}</span>
          </div>
        </>
      )}
      <div className="buy-total">
        <span>{recurring ? "Monthly total" : "Total"}</span>
        <b>{amount ? money(amount) : "Free"}</b>
      </div>
      {!user && recurring ? (
        <a className="buy-primary" href={login}>
          Log in to check out
        </a>
      ) : id && item.variants ? (
        <a className="buy-secondary" href={"/l/" + id}>
          Choose a version
        </a>
      ) : (
        <CartForm
          action={id ? "buy" : "pay"}
          fields={{ id }}
          className="buy-usd"
        >
          {!user && (
            <>
              <label>
                Email
                <input
                  type="email"
                  placeholder="you@example.com"
                  autoComplete="email"
                  name="email"
                  required
                />
              </label>
              <p className="buy-helper">
                Guest purchases stay on this browser for 30 days. Sign up here
                with the same email to keep them.
              </p>
              <a className="buy-text" href={login}>
                Log in instead
              </a>
            </>
          )}
          {dirty && (
            <span role="status" className="buy-helper">
              Update your quantities before checking out.
            </span>
          )}
          <button
            className="buy-primary"
            disabled={dirty || (!!amount && !demo && !paid)}
          >
            {amount ? <LockKeyhole size={16} /> : <BookOpen size={16} />}
            {!amount
              ? "Get for free"
              : demo
                ? "Simulate payment"
                : paid
                  ? "Continue to payment"
                  : "Payments unavailable"}
          </button>
          <small className="buy-assurance">
            Digital delivery to your library
          </small>
        </CartForm>
      )}
    </section>
  );
}
export default function Checkout(props) {
  const { rows, id, mobile, unavailable, offers = [] } = props;
  const [dirty, setDirty] = useState(() => new Set());
  if (unavailable)
    return (
      <main className="buy-page">
        <p role="status">
          Checkout is temporarily unavailable. Please try again later.
        </p>
      </main>
    );
  if (mobile)
    return (
      <main className="buy-page">
        <ProductCheckout {...props} />
      </main>
    );
  const local = rows.filter((row) => row.slug);
  const usd = rows.filter((row) => !row.slug);
  const multiple = local.length > 1;
  const shillings = local.reduce((a, r) => a + (r.tier_amount || 0), 0);
  return (
    <main className="buy-page">
      <Heading
        title={id ? "Checkout" : "Your cart"}
        href={id ? "/l/" + id : "/discover"}
        back={id ? "Back to product" : "Continue shopping"}
      />
      {!rows.length ? (
        <EmptyCollection
          title="Your cart is empty"
          description="Find your next course, book or digital download."
        />
      ) : (
        <div className="buy-grid buy-cart">
          <section className="buy-card">
            <h2>
              <ShoppingBag size={21} />
              {rows.length} {rows.length === 1 ? "item" : "items"}
            </h2>
            {!!local.length && !!usd.length && (
              <p className="buy-helper">
                UGX and USD orders are paid separately.
              </p>
            )}
            {multiple && (
              <p className="buy-helper">
                Check out one UGX item at a time. Each payment has its own
                receipt.
              </p>
            )}
            {[...local, ...usd].map((row) => (
              <Line
                row={row}
                key={row.id + ":" + row.variant}
                direct={!!id}
                multiple={multiple}
                setDirty={setDirty}
              />
            ))}
          </section>
          <aside className="buy-side">
            {!!local.length && (
              <section className="buy-summary">
                <h2>{usd.length ? "UGX orders" : "Order summary"}</h2>
                {multiple &&
                  local.map((row) => (
                    <div className="buy-row" key={row.id + ":" + row.variant}>
                      <span>
                        {row.title} · {row.variant}
                      </span>
                      <span>
                        {row.tier_amount ? ugx(row.tier_amount) : "Unavailable"}
                      </span>
                    </div>
                  ))}
                <div className="buy-total">
                  <span>Total</span>
                  <b>{ugx(shillings)}</b>
                </div>
                {!multiple && !!shillings && (
                  <a
                    className="buy-primary"
                    href={purchasePath(
                      local[0].id,
                      local[0].variant,
                      local[0].referrer,
                      true,
                    )}
                  >
                    Go to checkout <ArrowRight size={17} />
                  </a>
                )}
                {multiple && (
                  <p className="buy-helper">
                    Choose “Check out” next to the item you want to pay for.
                  </p>
                )}
                <p className="buy-delivery">
                  <BookmarkCheck size={17} />
                  Digital delivery to your Vault
                </p>
              </section>
            )}
            {!!usd.length && (
              <UsdSummary {...props} rows={usd} dirty={dirty.size > 0} />
            )}
          </aside>
        </div>
      )}
      {offers
        .filter((o) => !rows.some((r) => r.id === o.id))
        .map((o) => (
          <p className="buy-guest" key={o.id}>
            You may also like{" "}
            <a className="buy-text" href={"/l/" + o.id}>
              {o.title}
            </a>
          </p>
        ))}
    </main>
  );
}
