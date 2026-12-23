import { Promo } from "./Promo";
import { discount, normalize, promos, equivalent } from "../lib/commerce.mjs";
import { useCategories } from "./CategoryContext";
import { Categories, ListingAssistant } from "./ListingTools";
import { storeKey } from "../lib/categories";
import { useState, useEffect, useRef } from "react";
import { Button } from "@openuidev/react-ui/Button";
import {
  Copy,
  MessageCircle,
  ShieldCheck,
  LockKeyhole,
  ArrowRight,
  Wallet,
  BookOpen,
} from "lucide-react";
import { ugx } from "../lib/market";
import {
  tiers,
  networks,
  languages,
  depositFor,
  sharePath,
  chunkBytes,
} from "../lib/uganda";

async function api(route, body) {
  const r = await fetch(
    "/api/v1/" + route,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Unable to complete this request.");
  return data;
}
const date = (n) =>
  new Date(Number(n)).toLocaleDateString("en-GB", {
    timeZone: "Africa/Kampala",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export function Mode({ mode }) {
  return mode === "pesapal-live" ? (
    <p>Pesapal · MTN MoMo, Airtel Money or card</p>
  ) : mode === "live" ? null : (
    <div className="ug-note">
      {mode === "disabled"
        ? "Mobile Money setup is pending. Payments and wallet linking are unavailable."
        : mode === "local"
          ? "Local simulator · No money moves."
          : mode === "pesapal-sandbox"
            ? "Pesapal sandbox · Test payments only."
            : "Sandbox · Only use provider test numbers."}
    </div>
  );
}
export function useAction() {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(fn) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return {
    run,
    busy,
    error: error && (
      <div role="alert" className="ug-error">
        {error}
      </div>
    ),
  };
}
export function Share({ title, path, origin }) {
  const [copied, copy] = useState(false),
    url = origin + path;
  return (
    <div className="ug-row">
      <a
        className="ug-link"
        target="_blank"
        rel="noreferrer"
        href={
          "https://wa.me/?text=" +
          encodeURIComponent(title + " · AKIBA\n" + url)
        }
      >
        <MessageCircle size={17} />
        WhatsApp
      </a>
      <button
        type="button"
        className="ug-link"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            copy(true);
          } catch {
            window.prompt("Copy link", url);
          }
        }}
      >
        <Copy size={16} />
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}
export function Phone({ fixed, hosted }) {
  return (
    <div className="ug-fields">
      <label>
        Mobile number
        <input
          type="tel"
          name="phone"
          autoComplete="tel"
          placeholder="07XX XXX XXX"
          required
          readOnly={!!fixed}
        />
      </label>
      <label>
        {hosted ? "Phone network (card also available at checkout)" : "Network"}
        <select name="network" defaultValue={fixed || "mtn"} disabled={!!fixed}>
          {Object.entries(networks).map(([value, name]) => (
            <option value={value} key={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
function Connect({ mode }) {
  const [sent, setSent] = useState(null),
    { run, error, busy } = useAction();
  function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      if (sent) {
        await api("wallet", {
          ...data,
          network: sent.network,
          action: "verify",
        });
        location.reload();
      } else
        setSent({
          ...(await api("wallet", { ...data, action: "request" })),
          network: data.network,
        });
    });
  }
  return (
    <form onSubmit={submit} className="ug-card ug-stack">
      <h2>Connect your payout wallet</h2>
      <p>
        Keep 90% of direct and ticket sales and 80% of marketplace sales.
        Earnings have a seven-day hold. Verify your identity before withdrawal.
      </p>
      <Mode mode={mode} />
      <Phone fixed={sent?.network} />
      {sent && (
        <>
          <label>
            Verification code{" "}
            {sent.testCode
              ? "· Test code " + sent.testCode
              : "· Check your SMS"}
            <input
              required
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
            />
          </label>
          <button
            type="button"
            className="ug-link"
            onClick={() => setSent(null)}
          >
            Change number or request a new code
          </button>
          <div className="ug-fields">
            <label>
              Public name
              <input name="name" required maxLength={90} />
            </label>
            <label>
              Creator handle
              <input
                name="handle"
                placeholder="kintu_studio"
                required
                pattern="[A-Za-z][A-Za-z0-9_]{2,23}"
              />
            </label>
          </div>
          <label>
            Professional registration number (optional)
            <input name="registration" maxLength={80} />
          </label>
        </>
      )}
      {error}
      <Button type="submit" disabled={busy || mode === "disabled"}>
        {sent ? "Verify and link wallet" : "Send SMS code"}
      </Button>
    </form>
  );
}
function Earnings({ mode, wallet, transfers, products, origin }) {
  const { run, error, busy } = useAction();
  const sum = (states) =>
    ugx(
      transfers
        .filter((t) => states.includes(t.status))
        .reduce((a, x) => a + x.amount, 0),
    );
  return (
    <>
      <Mode mode={mode} />
      <section className="ug-card ug-balance ug-stack">
        <span>
          <Wallet size={20} /> {wallet.display_name} · @{wallet.handle} ·{" "}
          {wallet.suspended
            ? "Suspended"
            : wallet.verified
              ? "Verified"
              : "Phone linked"}
        </span>
        <div>
          <small>
            Linked to {networks[wallet.network]} · {wallet.phone}
          </small>
          <h2>UGX sales</h2>
          <a href="/earnings" className="ug-link">
            Check available USD and request payout →
          </a>
        </div>
        <div className="ug-fields">
          <div>
            On hold<h3>{sum(["held"])}</h3>
          </div>
          <div>
            Released from hold<h3>{sum(["queued", "processing"])}</h3>
          </div>
        </div>
      </section>
      <div className="ug-row">
        <a href="/create" className="ak-cta">
          Publish a product <ArrowRight size={16} />
        </a>
        <a href="/dashboard" className="ug-link">
          Creator dashboard
        </a>
      </div>
      <h2>Your listings</h2>
      {error}
      {!products.length && (
        <p>Publish a file to get a link you can share in WhatsApp.</p>
      )}
      {products.map((p) => {
        const path = sharePath(wallet.handle, p.slug);
        return (
          <article className="ug-card ug-stack" key={p.id}>
            <div className="ug-row">
              <h3>{p.published ? <a href={path}>{p.title}</a> : p.title}</h3>{" "}
              {ugx(p.price)}
              <button
                className="ug-link"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api("visibility", {
                      id: p.id,
                      publish: !p.published,
                    });
                    location.reload();
                  })
                }
              >
                {p.published ? "Unpublish" : "Publish"}
              </button>
            </div>
            {!!p.published && (
              <Share title={p.title} path={path} origin={origin} />
            )}
          </article>
        );
      })}
      <h2>Transfers</h2>
      <p>
        Earn 10% by sharing a referral link from another creator’s product page.
      </p>
      {transfers.map((t) => (
        <div key={t.order_id} className="ug-card">
          <div className="ug-row">
            <h3>{t.title}</h3>
            <b>{ugx(t.amount)}</b>
          </div>
          <small>
            {t.role} · {t.stage} · {t.status}
            {t.status === "held"
              ? " until " + date(t.due)
              : " · " + date(t.updated)}{" "}
            · {t.order_id.slice(0, 8)}
          </small>
        </div>
      ))}
    </>
  );
}
async function upload(file, setProgress, voice = false) {
  const kind = voice
    ? "voice"
    : /\.pdf$/i.test(file.name)
      ? "pdf"
      : /\.zip$/i.test(file.name)
        ? "zip"
        : file.type.startsWith("image/")
          ? "image"
          : "audio";
  const { asset: id } = await api("upload", {
    action: "begin",
    kind,
    bytes: file.size,
    name: file.name,
  });
  for (let i = 0; i < file.size; i += chunkBytes) {
    setProgress(
      "Uploading " +
        file.name +
        " · " +
        Math.round((100 * i) / file.size) +
        "%",
    );
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("Unable to read file."));
      reader.readAsDataURL(file.slice(i, i + chunkBytes));
    });
    await api("upload", { action: "part", part: i / chunkBytes, id, data });
  }
  setProgress("Preparing " + file.name);
  await api("upload", { action: "finish", id });
  return id;
}
function Publish({ origin, stores }) {
  const { categoryName } = useCategories();
  const [path, setPath] = useState(stores[0]),
    [category, setStore] = useState(stores[0]),
    [progress, setProgress] = useState(""),
    [done, setDone] = useState(null);
  const build = category === "build",
    options = build ? tiers : [["Full access", "", 10000]];
  const { run, error, busy } = useAction();
  function submit(e) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    run(async () => {
      try {
        const body = {
          store: category,
          category: data.get("category"),
          options: [],
          installments: data.has("installments"),
          health: data.has("health"),
        };
        for (const k of ["title", "description", "site", "language", "cover"])
          body[k] = data.get(k);
        for (const i of options.keys())
          body.options.push({
            price: Number(data.get("price" + i)),
            asset: await upload(data.get("file" + i), setProgress),
          });
        if (data.get("voice").size)
          body.voice = await upload(data.get("voice"), setProgress, true);
        const { path } = await api("publish", body);
        setDone({ title: body.title, path });
      } finally {
        setProgress("");
      }
    });
  }
  if (!stores.length) return <p>New Mobile Money listings are paused.</p>;
  if (done)
    return (
      <div className="ug-card ug-stack">
        <ShieldCheck />
        <h2>Your product is live</h2>
        <a href={done.path}>{origin + done.path}</a>
        <Share origin={origin} {...done} />
        <a className="ug-link" href="/wallet">
          Go to wallet
        </a>
      </div>
    );
  return (
    <form className="ug-stack" onSubmit={submit}>
      <section className="ug-card ug-stack">
        <div className="ug-fields">
          <label>
            Delivery store
            <select
              value={category}
              onChange={(e) => {
                setStore(e.target.value);
                if (path === category) setPath(e.target.value);
              }}
            >
              {stores.map((k) => (
                <option value={k} key={k}>
                  {categoryName(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Language
            <select name="language">
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <small>
          Your store sets file and package rules. Choose the marketplace
          category separately.
        </small>
        <Categories value={path} onChange={setPath} required />
        <label>
          Product title
          <input
            name="title"
            required
            maxLength={150}
            placeholder={
              build
                ? "Nansana three-bedroom house plan"
                : "Makerere computer science study guide"
            }
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            required
            rows={3}
            maxLength={4000}
            placeholder="What will the buyer receive?"
          />
        </label>
        <ListingAssistant key={category} onCategory={setPath} />
        <label>
          Cover image URL (optional)
          <input type="url" name="cover" placeholder="https://" />
        </label>
        <label>
          <input name="health" type="checkbox" /> Health content · add the
          medical disclaimer
        </label>
        <label>
          Public voice introduction (optional, 60 seconds, 2 MiB)
          <input name="voice" type="file" accept="audio/*" capture="user" />
        </label>
      </section>
      {build && (
        <div className="ug-card ug-stack">
          <label>
            Site license terms
            <input
              name="site"
              maxLength={150}
              required
              defaultValue="Single-site construction license"
            />
          </label>
          <label className="ug-check">
            <input type="checkbox" name="installments" />
            Offer a 30% Premium deposit for the first Basic plan page. Release
            the complete package after the remaining 70%.
          </label>
        </div>
      )}
      <p>
        Up to 100 MiB per file.{" "}
        {build
          ? "All public plan previews are blurred."
          : "Up to two PDF pages are public. The last page stays locked."}{" "}
        {category === "scholar" && "Suggested range · UGX 5,000–25,000."}
      </p>
      {options.map(([label, desc, price], i) => (
        <fieldset className="ug-card ug-stack" key={category + i}>
          <legend>{label}</legend>
          {desc && <span>{desc}</span>}
          <label>
            File
            <input
              type="file"
              required
              name={"file" + i}
              accept={
                category === "scholar" || (build && !i)
                  ? ".pdf"
                  : build
                    ? i === 1
                      ? ".pdf,.zip"
                      : ".zip"
                    : ".pdf,.zip,image/*,audio/*"
              }
            />
          </label>
          <label>
            Price in UGX
            <input
              name={"price" + i}
              type="number"
              min="1000"
              max="100000000"
              defaultValue={price}
              required
            />
          </label>
        </fieldset>
      ))}
      <label className="ug-check">
        <input type="checkbox" required />I own the rights to sell these files
        and can provide the listed services.
      </label>
      {error}
      <span role="status">{progress}</span>
      <Button type="submit" disabled={busy}>
        Publish and get share link
      </Button>
    </form>
  );
}

export function Preview({ item, mobile }) {
  const [page, select] = useState(1),
    url = "/api/v1/preview?id=" + item.id;
  const count =
    storeKey(item.store_key || item.category) === "build"
      ? 1
      : mobile.kind === "pdf"
        ? Math.min(3, mobile.pages)
        : mobile.kind === "image"
          ? 1
          : 0;
  return (
    <div className="ug-stack ug-preview">
      <div className="ug-row">
        <b>{item.language}</b>
        {!!item.verified && (
          <span>
            <ShieldCheck size={17} /> Verified creator
          </span>
        )}
      </div>
      {!!mobile.has_voice && (
        <>
          <b>Meet the creator</b>
          <audio controls preload="none" src={url + "&audio=1"} />
        </>
      )}
      {!!count && (
        <details>
          <summary>
            <BookOpen size={18} /> Preview ·{" "}
            {mobile.kind === "pdf" ? mobile.pages + "-page PDF" : "image"}
          </summary>
          <div className="ug-sheet">
            <img
              alt={"Preview " + page}
              src={url + "&page=" + page}
              loading="lazy"
            />
            {(page === count ||
              storeKey(item.store_key || item.category) === "build") && (
              <span>
                <LockKeyhole size={22} /> Locked
              </span>
            )}
          </div>
          <div className="ug-row">
            {Array.from({ length: count }, (_, i) => (
              <button
                className="ug-link"
                aria-pressed={i + 1 === page}
                key={i}
                onClick={() => select(i + 1)}
              >
                Page {i + 1}
              </button>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
function Pending({ id, mode }) {
  const [message, setMessage] = useState(
    "Approve the request on your handset. Never enter your Mobile Money PIN on AKIBA.",
  );
  const { run, error, busy } = useAction();
  useEffect(() => {
    let stopped = false,
      timer,
      tries = 0;
    async function poll() {
      try {
        const result = await api("status?id=" + id);
        if (stopped) return;
        if (result.status === "paid") {
          location.assign("/vault");
          return;
        }
        if (result.status === "failed") {
          setMessage("Payment failed. Return to the product to try again.");
          return;
        }
      } catch {
        if (!stopped)
          setMessage("Unable to verify yet. We’ll check again shortly.");
      }
      if (stopped) return;
      if (++tries < 60) timer = setTimeout(poll, 2000);
      else
        setMessage(
          "Still waiting for confirmation. Check your vault before starting another payment.",
        );
    }
    timer = setTimeout(poll, 2000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id]);
  return (
    <div className="ug-stack ug-note">
      <span role="status">{message}</span>
      {mode === "local" && (
        <div className="ug-row">
          {[true, false].map((approve) => (
            <button
              key={String(approve)}
              className="ug-link"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api("simulate?id=" + id, { approve });
                  location.assign("/vault");
                })
              }
            >
              Simulate {approve ? "approval" : "decline"}
            </button>
          ))}
        </div>
      )}
      {error}
      <a href="/vault" className="ug-link">
        Check my vault
      </a>
    </div>
  );
}
function Pay({ product, tier, amount, deposit, mode, referrer, parent }) {
  const [code, setCode] = useState("");
  const net = discount(
      amount,
      Object.hasOwn(promos, normalize(code)) ? code : "",
    ),
    due = deposit ? depositFor(net) : net;
  const [pending, start] = useState(null),
    key = useRef(null);
  const { run, error, busy } = useAction();
  if (pending) return <Pending {...pending} />;
  function pay(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    run(async () => {
      key.current ||= crypto.randomUUID();
      const result = await api("checkout", {
        ...data,
        product,
        tier,
        amount: due,
        code,
        deposit,
        parent,
        ref: referrer,
        requestKey: key.current,
      });
      if (result.url) location.assign(result.url);
      else start(result);
    });
  }
  return (
    <form onSubmit={pay} className="ug-stack">
      <Mode mode={mode} />
      {!parent && (
        <label>
          Name on your license
          <input name="name" required maxLength={80} autoComplete="name" />
        </label>
      )}
      <Phone hosted={mode.startsWith("pesapal")} />
      {!parent && <Promo {...{ code, setCode }} />}
      <small>
        {ugx(due)} · {equivalent(due, "UGX")}
        {deposit && " now, " + ugx(net - due) + " later"}
      </small>
      <small>
        {parent
          ? "Use the same phone and network as your deposit."
          : mode.startsWith("pesapal")
            ? "Choose Mobile Money or card at Pesapal."
            : "Approve on your phone. Your purchase will appear in this browser’s vault."}
      </small>
      {error}
      <Button type="submit" disabled={busy || mode === "disabled"}>
        {busy
          ? "Requesting payment…"
          : "Pay " +
            ugx(due) +
            (mode.startsWith("pesapal") ? " with Pesapal" : " with MoMo")}
      </Button>
    </form>
  );
}
export function MobileBuy({
  item,
  mobile,
  mode,
  wallet,
  referrer,
  user,
  origin,
}) {
  const [index, select] = useState(0),
    [partial, change] = useState(false);
  const { tier, amount } = mobile.tiers[index];
  const canRefer = wallet && !wallet.suspended && user.id !== item.owner;
  const [refer, toggle] = useState(false);
  const path =
    sharePath(item.handle, item.slug) +
    (canRefer && refer ? "?ref=" + wallet.handle : "");
  return (
    <div className="ug-stack">
      {user?.id === item.owner ? (
        <a href="/wallet" className="ak-cta">
          Manage listing
        </a>
      ) : (
        <>
          <fieldset>
            <legend>
              {mobile.tiers.length > 1
                ? "Choose a package"
                : "Pay with Mobile Money"}
            </legend>
            {mobile.tiers.map((t, i) => (
              <label key={t.tier} className="ak-option">
                <input
                  type="radio"
                  name="tier"
                  checked={index === i}
                  onChange={() => {
                    select(i);
                    change(false);
                  }}
                />
                <span>
                  {t.tier}
                  <small>{t.terms}</small>
                </span>
                <strong>{ugx(t.amount)}</strong>
              </label>
            ))}
            {tier !== "Basic" && mobile.site && <small>{mobile.site}</small>}
          </fieldset>
          {!!mobile.installments && tier === "Premium" && (
            <label className="ug-check">
              <input
                type="checkbox"
                checked={partial}
                onChange={(e) => change(e.target.checked)}
              />
              Pay 30% for the first plan page today. Pay{" "}
              {ugx(amount - depositFor(amount))} later for the complete package.
            </label>
          )}
          <Pay
            key={tier + partial}
            {...{ tier, mode, referrer }}
            amount={amount}
            deposit={partial}
            product={item.id}
          />
        </>
      )}
      {canRefer ? (
        <label className="ug-check">
          <input
            type="checkbox"
            checked={refer}
            onChange={(e) => toggle(e.target.checked)}
          />
          Include my referral and earn 10% on eligible sales
        </label>
      ) : (
        !wallet && (
          <a className="ug-link" href="/wallet">
            Connect a wallet to earn 10% on referrals
          </a>
        )
      )}
      <Share origin={origin} title={item.title} path={path} />
    </div>
  );
}
function Purchase({ order: o }) {
  const [page, setPage] = useState(1);
  const url = "/api/v1/file?id=" + o.id,
    deposit = o.stage === "deposit";
  return (
    <article className="ug-card ug-stack">
      <div className="ug-row">
        <h3>
          <a href={"/l/" + o.product}>{o.title}</a>
        </h3>
        <b>{ugx(o.amount)}</b>
      </div>
      <small>
        {o.tier} · {o.stage} · {o.status} · {date(o.created)} · {o.mode}
      </small>
      {o.status === "pending" && <Pending {...o} />}
      {o.status === "paid" &&
        (o.revoked ? (
          <p>Access revoked</p>
        ) : (
          <>
            {deposit || o.tier === "Basic" ? (
              <details>
                <summary>View licensed plan</summary>
                <img
                  src={url + "&page=" + page}
                  alt={"Licensed page " + page}
                  loading="lazy"
                />
                {!deposit && (
                  <div className="ug-row">
                    <button
                      disabled={page === 1}
                      onClick={() => setPage(page - 1)}
                    >
                      Previous
                    </button>
                    {page} / {o.pages}
                    <button
                      disabled={page >= o.pages}
                      onClick={() => setPage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                )}
              </details>
            ) : (
              <div className="ug-row">
                <a className="ak-cta" href={url}>
                  Download {o.filename}
                </a>
                <a className="ug-link" href={"/offline.html?order=" + o.id}>
                  Save offline
                </a>
              </div>
            )}
            <small>
              Order · {o.id.slice(0, 8)} · License · {o.license}
            </small>
            {o.dispute ? (
              <p>Case status · {o.dispute}</p>
            ) : (
              <Dispute id={o.id} />
            )}
            {deposit &&
              !o.remainder &&
              (!o.dispute || o.dispute === "dismissed") && (
                <details>
                  <summary>
                    Unlock full package · {ugx(o.total - o.amount)}
                  </summary>
                  <Pay
                    parent={o.id}
                    mode={o.mode}
                    amount={o.total - o.amount}
                  />
                </details>
              )}
          </>
        ))}
    </article>
  );
}
export default function Uganda(props) {
  const { view, wallet, rows, user } = props;
  if (view === "review") return <Review {...props} />;
  if (view === "create" && !wallet && props.mode === "disabled")
    return (
      <section className="ug-page ug-stack">
        <h1>What would you like to create?</h1>
        <p>
          Mobile Money is unavailable. You can still publish for free without a
          wallet.
        </p>
        <div className="ug-card ug-stack">
          <BookOpen aria-hidden="true" />
          <h2>Digital product</h2>
          <p>
            Share a download, e-book or course. Leave the price at zero for free
            access.
          </p>
          <a className="ug-link" href="/products/new">
            Create a product →
          </a>
        </div>
        <div className="ug-card ug-stack">
          <h2>Event</h2>
          <p>Offer free admission and check guests in with QR tickets.</p>
          <a className="ug-link" href="/events/new">
            Create an event →
          </a>
        </div>
      </section>
    );
  return (
    <section className="ug-page ug-stack">
      <div className="ug-row">
        <h1>
          {
            {
              create: "Sell in Uganda",
              vault: "My vault",
              wallet: "My wallet",
            }[view]
          }
        </h1>
        {view === "create" ? (
          <a href="/products/new" className="ug-link">
            Create a USD product
          </a>
        ) : view === "vault" ? (
          <a href="/library" className="ug-link">
            USD orders & library
          </a>
        ) : (
          <a className="ug-link" href="/earnings">
            Stripe payouts
          </a>
        )}
      </div>
      {view === "create" ? (
        <a className="ug-link" href="/events/new">
          Organizing an event? Sell tickets →
        </a>
      ) : view === "vault" ? (
        <a className="ug-link" href="/events/tickets">
          My event tickets →
        </a>
      ) : (
        <a className="ug-link" href="/events/manage">
          Manage events →
        </a>
      )}
      {props.reviewer && (
        <a href="/review" className="ug-link">
          Review wallets and disputes
        </a>
      )}
      {view === "vault" ? (
        <>
          <p>
            Your Mobile Money orders and licenses.{" "}
            {!user &&
              "Guest purchases are linked to this browser for 30 days. Save your downloads before clearing cookies."}
          </p>
          <a href="/offline.html" className="ug-link">
            Open offline vault
          </a>
          {rows.length ? (
            rows.map((o) => <Purchase key={o.id} order={o} />)
          ) : (
            <div className="ug-card ug-stack">
              <BookOpen />
              <h2>Your vault is empty</h2>
              <a href="/discover" className="ug-link">
                Explore the marketplace <ArrowRight size={17} />
              </a>
            </div>
          )}
        </>
      ) : !wallet ? (
        <Connect {...props} />
      ) : view === "create" ? (
        <Publish {...props} />
      ) : (
        <Earnings {...props} />
      )}
    </section>
  );
}

function Dispute({ id }) {
  const { run, error, busy } = useAction();
  return (
    <details>
      <summary>Report a problem</summary>
      <form
        className="ug-stack"
        onSubmit={(e) => {
          e.preventDefault();
          const reason = new FormData(e.currentTarget).get("reason");
          run(async () => {
            await api("dispute?id=" + id, { reason });
            location.reload();
          });
        }}
      >
        <label>
          Describe the problem. Leave out your PIN and personal information.
          <textarea required name="reason" maxLength={1000} />
        </label>
        {error}
        <Button type="submit" disabled={busy}>
          Send for review
        </Button>
      </form>
    </details>
  );
}
function Decide({ subject, actions }) {
  const { run, error, busy } = useAction();
  return (
    <>
      {error}
      <div className="ug-row">
        {actions.map(([action, label]) => (
          <button
            key={action}
            className="ug-link"
            disabled={busy}
            onClick={() => {
              const reason = window.prompt(
                label + " · Enter a reason for the review record.",
              );
              if (reason)
                run(async () => {
                  await api("review", { subject, action, reason });
                  location.reload();
                });
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
function Review({ cases, wallets, refunds }) {
  return (
    <section className="ug-page ug-stack">
      <h1>Marketplace review</h1>
      <a className="ug-link" href="/admin/categories">
        Manage categories →
      </a>
      <a className="ug-link" href="/earnings">
        KYC and payout approvals
      </a>
      <h2>Failed ticket refunds</h2>
      {!refunds.length && <p>No refunds need review.</p>}
      {refunds.map((r) => (
        <article key={r.refund_id} className="ug-stack ug-card">
          <h3>
            {r.title} · {ugx(r.amount)}
          </h3>
          <span>
            {r.mode} · Booking {r.id}
          </span>
          <small>Failed refund {r.refund_id}</small>
          <p>
            Confirm with the provider that the previous refund failed and no
            manual refund was sent. A retry queues a new request for the full
            amount.
          </p>
          <Decide
            subject={r.refund_id}
            actions={[["retryRefund", "Queue refund retry"]]}
          />
        </article>
      ))}
      <h2>Open disputes</h2>
      <p>
        Upheld cases revoke the disputed license, stop unsent transfers and
        unpublish the product. Handle refunds separately with the provider.
      </p>
      {!cases.length && <p>No open cases</p>}
      {cases.map((c) => (
        <article key={c.order_id} className="ug-stack ug-card">
          <h3>
            {c.title} · @{c.handle}
          </h3>
          <small>{c.order_id}</small>
          <p>{c.reason}</p>
          <Decide
            subject={c.order_id}
            actions={[
              ["dismiss", "Dismiss and release hold"],
              ["uphold", "Uphold and revoke access"],
            ]}
          />
        </article>
      ))}
      <h2>Creator verification</h2>
      <p>
        Confirm identity and registration with the issuing authority before
        verifying a creator.
      </p>
      {wallets.map((w) => (
        <article className="ug-stack ug-card" key={w.handle}>
          <h3>
            {w.display_name} · @{w.handle}
          </h3>
          <span>
            {w.phone} · {w.registration || "No registration on file"}
          </span>
          <Decide
            subject={w.handle}
            actions={[
              w.verified
                ? ["unverify", "Remove verification"]
                : ["verify", "Verify creator"],
              w.suspended
                ? ["restore", "Restore wallet"]
                : ["suspend", "Suspend wallet"],
            ]}
          />
        </article>
      ))}
    </section>
  );
}
