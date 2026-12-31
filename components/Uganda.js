import DownloadLink from "./DownloadLink";
import CartForm from "./CartForm";
import { can } from "../lib/permissions";
import { EmptyCollection } from "./PageIntro";
import { productFile } from "../lib/product-file.mjs";
import { storeKey } from "../lib/categories";
import { useState, useEffect, useRef } from "react";
import { Button } from "@openuidev/react-ui/Button";
import {
  ShoppingCart,
  Smartphone,
  CreditCard,
  RefreshCw,
  CircleCheck,
  CircleX,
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
  collectionError,
  checkoutChoices,
  mobileMethod,
  phoneNumber,
  depositFor,
  split,
  sharePath,
  purchasePath,
  masked,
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
  return mode === "live" ? null : (
    <div className="ug-note">
      {mode === "disabled"
        ? "Mobile Money setup is pending. Payments and wallet linking are unavailable."
        : mode === "local"
          ? "Local simulator · No money moves."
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
export function Phone({ fixed, hosted = false, label = "Mobile number" }) {
  return (
    <div className="ug-fields">
      <label>
        {label}
        <input
          type="tel"
          name="phone"
          autoComplete="tel"
          placeholder="07XX XXX XXX"
          required
          readOnly={!!fixed}
        />
      </label>
      {!hosted && (
        <label>
          Network
          <select
            name="network"
            defaultValue={fixed || "mtn"}
            disabled={!!fixed}
          >
            {Object.entries(networks).map(([value, name]) => (
              <option value={value} key={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
export function Connect({ mode, hosted, onLinked, affiliate = false }) {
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
        if (onLinked) onLinked();
        else location.reload();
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
        {affiliate
          ? "Link your own Mobile Money number to get your referral links and receive commissions."
          : hosted
            ? "Link your payout number by SMS to accept KaCyberPay payments. Your 80% share appears here for manual payout."
            : "Receive 80% of each UGX sale on your phone. The first three sales have a 24-hour hold until your creator identity is verified."}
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
function Listings({ wallet, products, origin, mode, hosted }) {
  const { run, error, busy } = useAction();
  return (
    <>
      <div className="ug-row">
        <h2>Your listings</h2>
        <a className="ug-link" href="/products">
          Manage products →
        </a>
      </div>
      {error}
      {!products.length && (
        <p>Publish a file to get a link you can share in WhatsApp.</p>
      )}
      {products.map((p) => {
        const path = sharePath(wallet?.handle, p.slug, p.id);
        return (
          <article className="ug-card ug-stack" key={p.id}>
            <div className="ug-row">
              <h3>{p.published ? <a href={path}>{p.title}</a> : p.title}</h3>{" "}
              {ugx(p.price)}
              <button
                className="ug-link"
                disabled={
                  busy ||
                  (!p.published && !wallet && !hosted && mode !== "disabled")
                }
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
    </>
  );
}
function Earnings({ mode, wallet, transfers, products, origin, user }) {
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
            Sent to {networks[wallet.network]} · {wallet.phone}
          </small>
          <h1>{sum(["paid"])}</h1>
        </div>
        <div className="ug-fields">
          <div>
            On hold<h3>{sum(["held"])}</h3>
          </div>
          <div>
            Awaiting payout<h3>{sum(["queued", "processing"])}</h3>
          </div>
        </div>
      </section>
      {user.canSell && <Listings {...{ wallet, products, origin, mode }} />}
      <h2>Transfers</h2>
      <p>
        <a href="/earn" className="ug-link">
          Find products to promote and earn 10% →
        </a>
      </p>
      {transfers.map((t) => (
        <div key={t.order_id} className="ug-card">
          <div className="ug-row">
            <h3>{t.title}</h3>
            <b>{ugx(t.amount)}</b>
          </div>
          <small>
            {t.role} · {t.stage} · {t.status}
            {t.channel === "kacyber" && " · KaCyberPay · Manual payout"}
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
function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = reader.onabort = () =>
      reject(
        Error("Unable to read the selected file. Please choose it again."),
      );
    reader.readAsDataURL(file);
  });
}
async function upload(file, setProgress, kind, name = file.name) {
  const limit = kind === "cover" ? 10 : kind === "voice" ? 2 : 100;
  if (!file.size || file.size > limit * chunkBytes)
    throw Error(name + " must be a non-empty file up to " + limit + " MiB.");
  const { asset: id } = await api("upload", {
    action: "begin",
    kind,
    bytes: file.size,
    name,
  });
  for (let i = 0; i < file.size; i += chunkBytes) {
    setProgress(
      "Uploading " + name + " · " + Math.round((100 * i) / file.size) + "%",
    );
    const data = await readFile(file.slice(i, i + chunkBytes));
    await api("upload", { action: "part", part: i / chunkBytes, id, data });
  }
  setProgress("Preparing " + name);
  await api("upload", { action: "finish", id });
  return id;
}
export async function saveProduct(data, setProgress, { mobile, publish }) {
  const body = Object.fromEntries(
    [...data].filter(([, value]) => typeof value === "string"),
  );
  const primary = data.get("file0");
  const cover = data.get("coverFile");
  if (cover?.name && (!cover.size || cover.size > 10 * chunkBytes))
    throw Error("Choose a cover image up to 10 MiB.");
  async function attach(file, field, label) {
    if (!file?.name && !file?.size) return;
    if (!file.size || file.size > 100 * chunkBytes)
      throw Error(label + " must be a non-empty file up to 100 MiB.");
    const { kind, name } = await productFile(file);
    if (!mobile && file.size <= 2 * chunkBytes) {
      setProgress("Preparing " + name);
      body.filename = name;
      body.fileContent = await readFile(file);
      return;
    }
    if (!mobile && kind !== "pdf")
      throw Error("Files over 2 MiB must be PDFs for free or USD products.");
    if (!kind)
      throw Error(
        label +
          " (" +
          name +
          ") is unsupported. Select a PDF, ZIP, image or audio file.",
      );
    if (
      field === "asset0" &&
      ["build", "scholar"].includes(body.store) &&
      kind !== "pdf"
    )
      throw Error("Select a PDF for " + label + ".");
    body[field] = await upload(file, setProgress, kind, name);
  }
  // Validate and upload the product before sending the optional public cover.
  await attach(primary, mobile ? "asset0" : "pdfAsset", "Product file");
  if (cover?.name)
    body.cover =
      "/api/product-cover?id=" + (await upload(cover, setProgress, "cover"));
  if (mobile) {
    const count = body.store === "build" ? tiers.length : 1;
    const options = [];
    for (let i = 0; i < count; i++) {
      if (i)
        await attach(data.get("file" + i), "asset" + i, tiers[i][0] + " file");
      options.push({
        price: Number(body[i ? "price" + i : "price"]),
        asset: body["asset" + i],
      });
    }
    if (data.get("voice")?.name)
      body.voiceAsset = await upload(data.get("voice"), setProgress, "voice");
    if (publish)
      return api("publish", {
        ...body,
        draftId: body.id || undefined,
        voice: body.voiceAsset,
        referrals: data.has("referrals"),
        installments: data.has("installments"),
        options,
      });
    body.saveDraft = "1";
  } else if (publish) body.published = "on";
  else body.saveDraft = "1";
  const response = await fetch("/api/save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error(
      response.status === 400
        ? await response.text()
        : "Could not save this product. Check the file and try again.",
    );
  if (!response.redirected || new URL(response.url).pathname !== "/products")
    throw Error("Please sign in again to save your product.");
  location.assign("/products");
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
export function ResumeCheckout({ id, amount }) {
  const { run, error, busy } = useAction();
  return (
    <>
      <button
        type="button"
        disabled={busy}
        className="ug-link"
        onClick={() =>
          run(async () => {
            const result = await api("resume-checkout", { id, amount });
            if (result.url) location.assign(result.url);
            else location.reload();
          })
        }
      >
        {busy ? "Checking payment…" : "Resume KaCyberPay checkout"}
      </button>
      {error}
    </>
  );
}
function Pending({
  id,
  mode,
  network,
  amount,
  method,
  number,
  status,
  receipt = false,
  tier,
  stage,
  onRetry,
  product,
}) {
  const hosted = network === "kacyber" && !mobileMethod(method);
  const [state, setState] = useState(status || "pending");
  const [warning, warn] = useState("");
  const [round, recheck] = useState(0);
  const [checking, setChecking] = useState(false);
  const [paused, pause] = useState(false);
  const { run, error, busy } = useAction();
  const panel = useRef(null);
  const failed = state === "failed";
  const completed = state === "paid" || state === "test_completed";
  const test = state === "test_completed";
  const download =
    receipt && state === "paid" && tier !== "Basic" && stage !== "deposit";
  useEffect(() => {
    if (receipt) panel.current?.focus();
    if (state === "paid") window.dispatchEvent(new Event("akiba:cart"));
  }, [receipt, state]);
  useEffect(() => {
    if (state !== "pending") return;
    pause(false);
    let stopped = false,
      timer,
      tries = 0;
    async function poll() {
      try {
        const result = await api("status?id=" + id);
        if (stopped) return;
        if (["paid", "test_completed", "failed"].includes(result.status)) {
          setState(result.status);
          if (!receipt && result.status !== "failed") location.reload();
          return;
        }
        warn("");
      } catch {
        if (!stopped)
          warn(
            "We couldn’t confirm this payment yet. We’ll check again. If you were charged, don’t pay again.",
          );
      } finally {
        if (!stopped) setChecking(false);
      }
      if (stopped) return;
      if (++tries < 48) timer = setTimeout(poll, tries < 12 ? 2500 : 6000);
      else {
        pause(true);
        warn(
          "Confirmation is taking longer than usual. Check your Vault before paying again.",
        );
      }
    }
    timer = setTimeout(poll, round ? 0 : 2000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [id, state, round, receipt]);
  const Icon = completed
    ? CircleCheck
    : failed
      ? CircleX
      : hosted
        ? CreditCard
        : Smartphone;
  return (
    <section
      ref={panel}
      tabIndex={-1}
      className={
        "buy-status " +
        (failed ? "is-failed" : completed ? "is-paid" : "is-waiting")
      }
    >
      <span className="buy-state-icon">
        <Icon size={30} />
      </span>
      <div role="status">
        <h2>
          {test
            ? "Test payment complete"
            : completed
              ? "Payment received"
              : failed
                ? "Payment unsuccessful"
                : hosted
                  ? "Waiting for confirmation"
                  : "Approve on your phone"}
        </h2>
        <strong>
          {ugx(amount)}
          {checkoutLabels[method] ? " · " + checkoutLabels[method] : ""}
        </strong>
        <p>
          {test
            ? "This was a sandbox payment. No access or earnings were issued."
            : completed
              ? "Your purchase is ready in your Vault."
              : failed
                ? "The provider did not confirm this payment. Check your details or choose another payment method."
                : hosted
                  ? "If you closed KaCyberPay, resume your payment below. This page updates automatically."
                  : `Check the prompt${number ? " on " + number : ""}. Review the amount and any network fees. Enter your PIN only on your phone’s payment prompt.`}
        </p>
      </div>
      {!completed && !failed && (
        <>
          {!paused && (
            <div className="buy-wait">
              <i />
              Checking payment automatically
            </div>
          )}
          {warning && <div role="status">{warning}</div>}
          {hosted && <ResumeCheckout id={id} amount={amount} />}
          <button
            className="buy-secondary"
            disabled={checking}
            type="button"
            onClick={() => {
              setChecking(true);
              recheck((r) => r + 1);
            }}
          >
            <RefreshCw size={16} />
            {checking ? "Checking…" : "Check payment status"}
          </button>
          {mode === "local" && (
            <div className="ug-row">
              {[true, false].map((approve) => (
                <button
                  type="button"
                  key={String(approve)}
                  className="ug-link"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const result = await api("simulate?id=" + id, {
                        approve,
                      });
                      if (receipt) setState(result.status);
                      else location.reload();
                    })
                  }
                >
                  Simulate {approve ? "approval" : "decline"}
                </button>
              ))}
            </div>
          )}
          {error}
        </>
      )}
      {failed &&
        (onRetry ? (
          <button className="buy-primary" type="button" onClick={onRetry}>
            Try again
          </button>
        ) : product ? (
          <a className="buy-secondary" href={"/l/" + product}>
            Return to product
          </a>
        ) : null)}
      {download && (
        <a className="buy-primary" href={"/api/v1/file?id=" + id} download>
          Download product <ArrowRight size={16} />
        </a>
      )}
      {receipt && (
        <a
          className={completed && !download ? "buy-primary" : "buy-text"}
          href={"/vault#order-" + id}
        >
          {completed ? "Open my Vault" : "Check my vault"}{" "}
          <ArrowRight size={16} />
        </a>
      )}
      <small>Order reference · {id.slice(0, 8).toUpperCase()}</small>
    </section>
  );
}
const checkoutLabels = {
  mtn: "MTN Mobile Money",
  airtel: "Airtel Money",
  hosted_momo: "Mobile Money",
  hosted_card: "Debit card",
  card: "Debit card",
};
export function Pay({
  product,
  tier,
  amount,
  deposit,
  mode,
  referrer,
  parent,
  hosted,
  methods = [],
  ownProduct = false,
  previous,
  onStage,
}) {
  const choices = hosted ? checkoutChoices(methods) : [];
  const [method, setMethod] = useState(
    choices.includes(previous?.method) ? previous.method : choices[0],
  );
  const card = method === "card" || method === "hosted_card";
  const [pending, start] = useState(previous);
  // Only keep these in memory for a retry on this page.
  const details = useRef({});
  const key = useRef(null);
  const submitting = useRef(false);
  const { run, error, busy } = useAction();
  const alert = useRef(null);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [!!error]);
  if (pending)
    return (
      <Pending
        {...pending}
        tier={tier}
        receipt={!!onStage}
        onRetry={() => {
          key.current = null;
          start(null);
          onStage?.("form");
          if (onStage) {
            const url = new URL(location.href);
            url.searchParams.delete("order");
            history.replaceState(history.state, "", url);
          }
        }}
      />
    );
  function pay(e) {
    e.preventDefault();
    if (submitting.current || busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget));
    const phone = phoneNumber(data.phone);
    run(async () => {
      const issue =
        !parent && collectionError(method, phone, amount, data.name);
      if (issue) throw Error(issue);
      if (!phone)
        throw Error("Enter a Ugandan mobile number, such as 0771 234 567.");
      if (!parent && !data.name.trim()) throw Error("Enter your name.");
      key.current ||= crypto.randomUUID();
      submitting.current = true;
      onStage?.("submitting");
      try {
        const result = await api("checkout", {
          ...data,
          product,
          tier,
          amount,
          deposit,
          parent,
          ref: referrer,
          requestKey: key.current,
        });
        if (onStage) {
          const url = new URL(location.href);
          url.searchParams.set("order", result.id);
          history.replaceState(history.state, "", url);
        }
        details.current = {
          name: data.name,
          phone: data.phone,
          network: data.network,
        };
        start({
          ...result,
          amount,
          stage: deposit ? "deposit" : "full",
          number: masked(phone),
          network: hosted ? "kacyber" : data.network,
        });
        onStage?.("payment");
        if (result.url) location.assign(result.url);
      } catch (e) {
        onStage?.("form");
        throw e;
      } finally {
        submitting.current = false;
      }
    });
  }
  return (
    <form onSubmit={pay} className="buy-pay" aria-busy={busy} method="post">
      <Mode mode={mode} />
      {hosted && mode === "sandbox" && (
        <strong>Test only. No product access or seller earnings.</strong>
      )}
      {hosted && (
        <fieldset disabled={busy}>
          <legend>Payment method</legend>
          <div className="buy-methods">
            {choices.map((value) => {
              const debit = value === "card" || value === "hosted_card";
              return (
                <label className="buy-method" key={value}>
                  <input
                    type="radio"
                    name="method"
                    value={value}
                    checked={method === value}
                    onChange={() => setMethod(value)}
                  />
                  <span
                    className={"buy-mark buy-logo-" + value}
                    aria-hidden="true"
                  >
                    {debit ? (
                      <CreditCard size={22} />
                    ) : value === "hosted_momo" ? (
                      <Smartphone size={20} />
                    ) : value === "mtn" ? (
                      "MTN"
                    ) : (
                      "airtel"
                    )}
                  </span>
                  <span>
                    {checkoutLabels[value]}
                    {debit && <small>Visa or Mastercard</small>}
                    {value === "hosted_momo" && (
                      <small>MTN Mobile Money or Airtel Money</small>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}
      <div className="buy-fields">
        {!parent && (
          <label>
            Name
            <input
              name="name"
              required
              maxLength={80}
              defaultValue={details.current.name}
              placeholder="Your name"
              autoComplete="name"
              readOnly={busy}
            />
          </label>
        )}
        <label>
          {card ? "Contact number" : "Mobile number"}
          <input
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            required
            defaultValue={details.current.phone}
            placeholder={method === "airtel" ? "0751 234 567" : "0771 234 567"}
            readOnly={busy}
          />
        </label>
        {!hosted && (
          <label>
            Network
            <select name="network" defaultValue={details.current.network}>
              {Object.entries(networks).map(([value, name]) => (
                <option value={value} key={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="buy-helper">
        {parent && "Use your original phone number. "}
        {card
          ? "Enter your card details on KaCyberPay’s secure page."
          : method === "hosted_momo"
            ? "Choose MTN or Airtel on KaCyberPay. Review any network fees on your phone before approving."
            : "Review any network fees on your phone before approving. Never enter your PIN here."}
      </p>
      {ownProduct && (
        <label className="buy-confirm" key={method + ":" + amount}>
          <input
            type="checkbox"
            name="confirmOwnPurchase"
            value={mode}
            required
          />
          <span>
            {mode === "live"
              ? `I’m buying my own product for ${ugx(amount)}. This is a real sale. AKIBA deducts ${ugx(split(amount, false).platform)} from my proceeds.`
              : "I’m testing checkout on my own product. No real money moves."}
          </span>
        </label>
      )}
      {error && (
        <div className="buy-error" ref={alert} tabIndex={-1}>
          {error}
        </div>
      )}
      <button
        className="buy-primary"
        type="submit"
        disabled={busy || mode === "disabled"}
      >
        <LockKeyhole size={17} />
        {busy
          ? "Requesting payment…"
          : (hosted && !mobileMethod(method) ? "Continue to pay " : "Pay ") +
            ugx(amount)}
      </button>
      {hosted && (
        <small className="buy-assurance">Secure payment by KaCyberPay</small>
      )}
    </form>
  );
}
export function CheckoutNotice({ checkout, user, seller = false }) {
  if (checkout === "platform")
    return (
      <div className="ug-note ug-stack">
        <span>
          {seller
            ? "Buyers can preview your listing. UGX checkout is paused across AKIBA. Once payments are enabled, buyers can use this same link."
            : "UGX checkout is paused across AKIBA. You can preview this product and try again later."}
        </span>
        {can(user, "admin") && (
          <a className="ug-link" href="/admin/settings#checkout">
            Check KaCyberPay settings →
          </a>
        )}
      </div>
    );
  if (checkout === "restricted" || checkout === "wallet")
    return (
      <div className="ug-note ug-stack">
        <span>
          Checkout is paused for this listing. The preview is available.
        </span>
        {seller &&
          (checkout === "wallet" ? (
            <a className="ug-link" href="/wallet">
              Link wallet to accept payments
            </a>
          ) : (
            <a className="ug-link" href="/support">
              Contact support about this listing
            </a>
          ))}
      </div>
    );
  if (!seller) return null;
  if (checkout === "payout_pending")
    return (
      <div className="ug-note ug-stack">
        Buyers can pay now. Your earnings stay on hold until you link a payout
        wallet and the hold period ends.
        <a className="ug-link" href="/wallet">
          Manage vendor payouts
        </a>
      </div>
    );
  if (checkout === "test")
    return <p>Test checkout only. Buyers cannot make real payments here.</p>;
  return checkout === "ready" ? <p>Buyers can pay using this link.</p> : null;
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
  const [index, select] = useState(0);
  const { tier, amount } = mobile.tiers[index];
  const canRefer =
    mobile.referrals && wallet && !wallet.suspended && user.id !== item.owner;
  const [refer, toggle] = useState(false);
  const listingPath = sharePath(item.handle, item.slug, item.id);
  if (mode === "disabled" || (!mobile.hosted && !item.handle))
    return (
      <div className="ug-stack">
        {mobile.tiers.map((t) => (
          <div className="ug-row" key={t.tier}>
            <span>{t.tier}</span>
            <strong>{ugx(t.amount)}</strong>
          </div>
        ))}
        <CheckoutNotice
          checkout={mobile.checkout}
          user={user}
          seller={user?.id === item.owner}
        />
        <Share origin={origin} title={item.title} path={listingPath} />
      </div>
    );
  const path = listingPath + (canRefer && refer ? "?ref=" + wallet.handle : "");
  return (
    <div className="buy-offer">
      {mobile.tiers.length === 1 ? (
        <div className="buy-package">
          <div>
            <strong>{tier}</strong>
            <small>{mobile.tiers[0].terms}</small>
          </div>
          <b>{ugx(amount)}</b>
        </div>
      ) : (
        <fieldset>
          <legend>Choose a package</legend>
          {mobile.tiers.map((t, i) => (
            <label key={t.tier} className="ak-option">
              <input
                type="radio"
                name="tier"
                checked={index === i}
                onChange={() => select(i)}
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
      )}
      <div className="buy-actions">
        <a className="buy-primary" href={purchasePath(item.id, tier, referrer)}>
          Buy now <ArrowRight size={18} />
        </a>
        <CartForm
          action="add"
          fields={{ id: item.id, variant: tier, ref: referrer }}
        >
          <button className="buy-secondary" type="submit">
            <ShoppingCart size={18} />
            Add to cart
          </button>
        </CartForm>
      </div>
      <div className="buy-assurance">
        <LockKeyhole size={15} />
        {mobile.hosted ? "Mobile Money or debit card" : "Mobile Money"} ·
        Delivery to Vault
      </div>
      {mobile.installments && tier === "Premium" ? (
        <small>
          Pay in full or start with {ugx(depositFor(amount))} at checkout.
        </small>
      ) : null}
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
        user?.id !== item.owner &&
        mobile.referrals &&
        !wallet && (
          <a className="ug-link" href="/earn">
            Join the affiliate network to earn 10%
          </a>
        )
      )}
      <Share origin={origin} title={item.title} path={path} />
    </div>
  );
}
function Purchase({ order: o, hosted, methods }) {
  const [page, setPage] = useState(1);
  const url = "/api/v1/file?id=" + o.id,
    deposit = o.stage === "deposit";
  return (
    <article id={"order-" + o.id} className="ug-card ug-stack">
      <div className="ug-row">
        <h3>
          <a href={"/l/" + o.product}>{o.title}</a>
        </h3>
        <b>{ugx(o.amount)}</b>
      </div>
      <small>
        {o.tier} · {o.stage} ·{" "}
        {o.status === "test_completed" ? "Test completed" : o.status} ·{" "}
        {date(o.created)} · {o.mode}
      </small>
      {o.status === "test_completed" && (
        <p>Sandbox payment confirmed. No access or earnings were issued.</p>
      )}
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
                <DownloadLink
                  className="ak-cta"
                  href={url}
                  title={o.title}
                  kind={o.kind}
                />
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
                    ownProduct={Number(o.own_product) === 1}
                    methods={methods}
                    hosted={hosted}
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
  return (
    <section className="ug-page ug-stack">
      <h1>{view === "vault" ? "My vault" : "Mobile Money wallet"}</h1>
      {!user && view === "vault" && (
        <a href="/library" className="ug-link">
          USD & free orders
        </a>
      )}
      {view === "vault" ? (
        <>
          <p>
            Your UGX orders and licenses.{" "}
            {!user &&
              "Guest purchases are linked to this browser for 30 days. Save your downloads before clearing cookies."}
          </p>
          <a href="/offline.html" className="ug-link">
            Open offline vault
          </a>
          {rows.length ? (
            rows.map((o) => (
              <Purchase
                key={o.id}
                order={o}
                hosted={props.hosted}
                methods={props.methods}
              />
            ))
          ) : (
            <EmptyCollection title="Your vault is empty" art="wallet" />
          )}
        </>
      ) : !wallet ? (
        <>
          {props.heldAmount > 0 && (
            <p className="ug-note">
              {ugx(props.heldAmount)} in earnings is on hold. Link your payout
              wallet to receive it after the hold period.
            </p>
          )}
          {!props.hosted && props.products.length > 0 && (
            <Listings {...props} />
          )}
          {props.mode === "disabled" ? (
            <Mode mode={props.mode} />
          ) : (
            <Connect {...props} />
          )}
          {props.hosted && props.products.length > 0 && <Listings {...props} />}
        </>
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
      <h2>Ticket refunds for review</h2>
      {!refunds.length && <p>No refunds need review.</p>}
      {refunds.map((r) => (
        <article key={r.refund_id} className="ug-stack ug-card">
          <h3>
            {r.title} · {ugx(r.amount)}
          </h3>
          <span>
            {r.mode} · Booking {r.id}
          </span>
          {r.network === "kacyber" ? (
            <p>
              Review this payment in KaCyberPay using the booking ID. Check for
              a prior refund before issuing one manually.
            </p>
          ) : (
            <>
              <small>Failed refund {r.refund_id}</small>
              <p>
                Confirm with the provider that the previous refund failed and no
                manual refund was sent. A retry queues a new request for the
                full amount.
              </p>
              <Decide
                subject={r.refund_id}
                actions={[["retryRefund", "Queue refund retry"]]}
              />
            </>
          )}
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
