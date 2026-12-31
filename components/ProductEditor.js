import { VerificationNotice } from "./SellerHome";
import { useState, useEffect } from "react";
import { Button } from "@openuidev/react-ui/Button";
import { kindLabels, marketplaceKinds, storeKey } from "../lib/categories";
import { ugx } from "../lib/market";
import { suggestions } from "../lib/listing-assistant";
import { tiers, languages, split } from "../lib/uganda";
import { useCategories } from "./CategoryContext";
import { Categories } from "./Categories";
import { GraduationCap, ArrowRight } from "lucide-react";
import { post as courseAction } from "./scholar/Shared";
import { coursePath } from "../lib/scholar/model";
import { ListingAssistant } from "./ListingTools";
import { Connect, saveProduct, Share, useAction } from "./Uganda";
import { Form } from "./Shared";

function Cover({ initial = "" }) {
  const [url, setUrl] = useState(initial || "");
  const [preview, setPreview] = useState("");
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  const local = url.startsWith("/api/product-cover?id=");
  return (
    <div className="ak-upload">
      <label>
        Cover image (optional)
        <input
          name="coverFile"
          type="file"
          accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(e) =>
            setPreview(
              e.target.files[0] ? URL.createObjectURL(e.target.files[0]) : "",
            )
          }
        />
      </label>
      <small>Public image · JPG, PNG or WebP up to 10 MiB</small>
      {(preview || local) && <img src={preview || url} alt="Cover preview" />}
      {!preview && local && (
        <button className="ug-link" type="button" onClick={() => setUrl("")}>
          Remove cover
        </button>
      )}
      {local ? (
        <input type="hidden" name="cover" value={url} />
      ) : (
        <details hidden={!!preview}>
          <summary>Use a cover URL instead</summary>
          <input
            aria-label="Cover URL"
            type="url"
            name="cover"
            value={url}
            disabled={!!preview}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
          />
        </details>
      )}
    </div>
  );
}

function Delivery({ stores, store, setStore, product, canPublish }) {
  const { referrals = true, draftFiles = {} } = product;
  const { categoryName } = useCategories();
  const build = store === "build";
  const options = build ? tiers : [];
  return (
    <>
      <details className="ak-listing-options">
        <summary>
          Delivery · {categoryName(store)} · Language &amp; voice intro
        </summary>
        <div className="ug-fields">
          <label>
            Delivery store
            <select
              name="store"
              value={store}
              onChange={(e) => setStore(e.target.value)}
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
            <select
              name="language"
              defaultValue={product.language || languages[0]}
            >
              {languages.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Voice introduction (optional, 60 seconds, 2 MiB)
          <input
            name="voice"
            type="file"
            accept="audio/*,.mp3,.m4a,.wav,.ogg"
          />
          {product.voice && (
            <>
              <small>
                Voice introduction saved. Choose a file to replace it.
              </small>
              <input type="hidden" name="voiceAsset" value={product.voice} />
            </>
          )}
        </label>
      </details>
      {build && (
        <>
          <label>
            Site license terms
            <input
              name="site"
              maxLength={150}
              required
              defaultValue={product.site || "Single-site construction license"}
            />
          </label>
          <label className="ug-check">
            <input
              type="checkbox"
              name="installments"
              defaultChecked={!!product.installments}
            />
            Offer a 30% Premium deposit for the first Basic plan page. Release
            the complete package after the remaining 70%.
          </label>
        </>
      )}
      <small>
        {build
          ? "All public plan previews are blurred."
          : "Up to two PDF pages are public. The last page stays locked."}
        {store === "scholar" && " Suggested range · UGX 5,000–25,000."}
      </small>
      {options.map(([label, desc, price], i) => (
        <fieldset className="ug-stack" key={i}>
          {build && (
            <legend>
              {label} · {desc}
            </legend>
          )}
          {i > 0 && (
            <>
              <label>
                {label} file from device
                {draftFiles[label] && (
                  <small>
                    Saved · {draftFiles[label].filename}
                    <input
                      type="hidden"
                      name={"asset" + i}
                      value={draftFiles[label].asset}
                    />
                  </small>
                )}
                <input
                  name={"file" + i}
                  type="file"
                  required={canPublish && !draftFiles[label]}
                  accept={
                    i === 1
                      ? ".pdf,.zip,application/pdf,application/zip"
                      : ".zip,application/zip"
                  }
                />
              </label>
              <label>
                {label} price in UGX
                <input
                  name={"price" + i}
                  type="number"
                  min="1000"
                  max="100000000"
                  defaultValue={draftFiles[label]?.amount ?? price}
                  required
                />
              </label>
            </>
          )}
        </fieldset>
      ))}
      <label className="ug-check">
        <input name="referrals" type="checkbox" defaultChecked={referrals} />{" "}
        Allow affiliates to promote this product
      </label>
      {canPublish && (
        <label className="ug-check">
          <input type="checkbox" required />I own the rights to sell these files
          and can provide the listed services.
        </label>
      )}
    </>
  );
}

export default function ProductEditor({
  product: p,
  user,
  mode,
  hosted,
  stores,
  origin,
  wallet,
}) {
  const categories = useCategories();
  const [matches, setMatches] = useState([]);
  const [path, setPath] = useState(p.category || "");
  const [currency, setCurrency] = useState(p.id && !p.slug ? "USD" : "UGX");
  // Remember each amount separately. Changing currency never converts a price.
  const [prices, setPrices] = useState({
    UGX: p.slug ? String(p.price) : "0",
    USD: p.slug ? "0" : String((p.price || 0) / 100),
  });
  const [kind, setKind] = useState(p.kind || "digital");
  const [selectedStore, setStore] = useState(
    stores.includes(p.store_key) ? p.store_key : "",
  );
  const [description, setDescription] = useState(p.description || "");
  const [selectedFile, setSelectedFile] = useState(false);
  const savedFile = p.draftFiles?.Basic;
  const [linked, setLinked] = useState(!!wallet);
  const [progress, setProgress] = useState("");
  const [done, setDone] = useState(null);
  const { run, error, busy } = useAction();
  const shillings = currency === "UGX";
  const mobile = shillings && (!!p.slug || Number(prices.UGX) > 0);
  const store =
    selectedStore ||
    (stores.includes(storeKey(path))
      ? storeKey(path)
      : stores.includes("books")
        ? "books"
        : stores[0]);
  const unavailable = !stores.length || !!wallet?.suspended;
  const paused = mode === "disabled";
  const canPublish =
    user.canSell && mobile && !unavailable && (paused || linked || hosted);
  const membership = kind === "membership";
  const lms = kind === "lms" && !p.id;
  function save(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    if (lms) {
      const fields = new FormData(form);
      run(async () => {
        const { id } = await courseAction({
          action: "create",
          title: fields.get("title"),
          category: path,
          instructor: fields.get("instructor"),
          summary: description,
        });
        location.assign(coursePath(id) + "/edit");
      });
      return;
    }
    const publish =
      user.canSell &&
      (!mobile || canPublish) &&
      e.nativeEvent.submitter?.name !== "saveDraft";
    if (!publish) {
      for (const name of ["title", "price", "cover"]) {
        const input = form.elements.namedItem(name);
        if (input && !input.reportValidity()) return;
      }
    }
    const data = new FormData(form);
    run(async () => {
      try {
        const result = await saveProduct(data, setProgress, {
          mobile,
          publish,
        });
        if (result?.path)
          setDone({ title: data.get("title"), path: result.path });
      } finally {
        setProgress("");
      }
    });
  }
  if (done)
    return (
      <div className="ug-card ug-stack">
        <h2>Your listing is public</h2>
        {paused && (
          <p>
            Buyers can preview your listing. Checkout stays paused until Mobile
            Money is available and your wallet is linked.
          </p>
        )}
        <a href={done.path}>{origin + done.path}</a>
        <Share origin={origin} {...done} />
        <a className="ug-link" href="/earn?view=vendor">
          Track sales and referrals →
        </a>
        <a className="ug-link" href="/create">
          Add another product →
        </a>
      </div>
    );
  return (
    <>
      <div className="ak-editor-title">
        <h1>
          {p.id ? "Edit product" : lms ? "New LMS course" : "New product"}
        </h1>
        {!p.id && !lms && (
          <a className="ug-link" href="/events/new">
            Organizing an event? Sell tickets →
          </a>
        )}
      </div>
      <VerificationNotice user={user} />
      <Form
        className="panel pad ak-editor"
        action="save"
        fields={{ id: p.id, currency }}
        onSubmit={save}
      >
        <fieldset className="ak-fields" disabled={busy}>
          <label>
            {lms ? "Course title" : "Name"}
            <input
              name="title"
              required
              maxLength={lms ? 120 : 150}
              defaultValue={p.title}
              placeholder={
                lms
                  ? "e.g. Poultry farming for beginners"
                  : "e.g. Biology revision notes"
              }
              onChange={(e) =>
                setMatches(suggestions(e.target.value, "", categories))
              }
            />
          </label>
          <label>
            Product type
            <select
              name="kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {Object.entries(p.id ? kindLabels : marketplaceKinds).map(
                ([value, label]) => (
                  <option
                    key={value}
                    value={value}
                    disabled={shillings && value === "membership"}
                  >
                    {label}
                    {shillings && value === "membership" ? " (USD only)" : ""}
                  </option>
                ),
              )}
            </select>
          </label>

          {!path && matches.length > 0 && (
            <div
              className="ak-category-picks"
              aria-label="Suggested categories"
            >
              {matches.map((k) => (
                <button
                  type="button"
                  key={k}
                  title={categories.label(k)}
                  onClick={() => setPath(k)}
                >
                  {categories.categoryName(k)}
                </button>
              ))}
            </div>
          )}
          <Categories
            value={path}
            onChange={setPath}
            required={lms || canPublish}
          />
          {!p.id && !lms && (
            <button
              className="ak-lms-option"
              type="button"
              onClick={() => setKind("lms")}
            >
              <GraduationCap size={24} />
              <span>
                Create LMS course
                <small>
                  Build lessons, quizzes and certificates in any category
                </small>
              </span>
              <ArrowRight size={18} />
            </button>
          )}
          {lms && (
            <>
              <div className="ak-lms-info">
                <GraduationCap size={24} />
                <p>
                  Build lessons, upload videos and files, add quizzes and issue
                  certificates in the course builder.
                </p>
              </div>
              <label>
                Instructor name
                <input
                  name="instructor"
                  required
                  maxLength={100}
                  defaultValue={wallet?.display_name || ""}
                  placeholder="Your public name"
                />
              </label>
              <label>
                Course description (optional)
                <textarea
                  maxLength={2400}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="What will learners achieve?"
                />
              </label>
              <small>
                Enrollment starts free. For paid access, link a published
                product in the course settings.
              </small>
              {(selectedFile || Number(prices[currency]) > 0) && (
                <small role="status">
                  The download file and price stay on the digital product form.
                  Switch back to keep editing them.
                </small>
              )}
              <button
                type="submit"
                className="ak-cta ak-lms-start"
                disabled={busy}
              >
                {busy ? "Creating draft…" : "Continue to course builder"}{" "}
                <ArrowRight size={17} />
              </button>
              <small>
                This saves a private draft in My products and Course studio.
              </small>
            </>
          )}
          <fieldset className="ak-fields" hidden={lms} disabled={lms}>
            <div className="ak-pricing">
              <label>
                {canPublish && store === "build" ? "Basic price" : "Price"}
                {p.id && " in " + currency}
                <input
                  required
                  name="price"
                  type="number"
                  inputMode={shillings ? "numeric" : "decimal"}
                  min={membership ? "0.01" : mobile ? "1000" : "0"}
                  max={shillings ? "100000000" : "999999.99"}
                  step={shillings ? "1" : "0.01"}
                  value={prices[currency]}
                  onChange={(e) =>
                    setPrices({ ...prices, [currency]: e.target.value })
                  }
                  onFocus={(e) => {
                    if (e.target.value === "0") e.target.select();
                  }}
                />
              </label>
              {!p.id && (
                <div role="group" aria-label="Currency" className="ak-currency">
                  {["UGX", "USD"].map((code) => (
                    <button
                      key={code}
                      type="button"
                      aria-pressed={currency === code}
                      disabled={membership && code === "UGX"}
                      onClick={() => setCurrency(code)}
                    >
                      {code}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {(!p.id || p.slug) && (
              <small role="status">
                {membership
                  ? "Monthly memberships are billed in USD."
                  : shillings
                    ? user.canSell && paused && !unavailable
                      ? mobile
                        ? "You can publish your listing now. Mobile Money checkout is paused."
                        : "Enter 0 for free access or at least UGX 1,000 for a paid listing."
                      : hosted
                        ? p.slug
                          ? "KaCyberPay · Minimum UGX 1,000."
                          : "KaCyberPay · Minimum UGX 1,000. Enter 0 for free access."
                        : p.slug
                          ? "Mobile Money · Minimum UGX 1,000."
                          : "Mobile Money · Minimum UGX 1,000. Enter 0 for free access."
                    : "Stripe · Enter dollars and cents or 0 for free access."}
              </small>
            )}
            {mobile && Number(prices.UGX) >= 1000 && (
              <div className="ak-sale-split">
                <strong>
                  You keep {ugx(split(Number(prices.UGX), true).creator)}
                </strong>
                <small>
                  On a referred sale, AKIBA pays the affiliate{" "}
                  {ugx(split(Number(prices.UGX), true).affiliate)} from its
                  share.
                </small>
              </div>
            )}
            <div className="ak-upload">
              <label>
                {mobile && store === "build"
                  ? "Basic PDF from device"
                  : "Product file from device"}
                <input
                  type="file"
                  name="file0"
                  required={canPublish && !savedFile}
                  accept={
                    !mobile
                      ? undefined
                      : store === "build" || store === "scholar"
                        ? ".pdf,application/pdf"
                        : ".pdf,.zip,application/pdf,application/zip,image/*,audio/*"
                  }
                  onChange={(e) => setSelectedFile(!!e.target.files[0])}
                />
              </label>
              {(kind === "ebook" || storeKey(path) === "books") && (
                <small>
                  Choose the book here. Add its cover separately below.
                </small>
              )}
              {mobile && savedFile && (
                <>
                  <input type="hidden" name="asset0" value={savedFile.asset} />
                  <small>Saved · {savedFile.filename}</small>
                </>
              )}
              {!mobile && p.filename && (
                <a href={"/api/download?id=" + p.id}>{p.filename}</a>
              )}
              <small>
                {mobile
                  ? store === "build" || store === "scholar"
                    ? "PDF up to 100 MiB"
                    : "PDF, ZIP, image or audio up to 100 MiB"
                  : "PDF up to 100 MiB. Other files up to 2 MiB."}
              </small>
            </div>
            <Cover initial={p.cover} />
            <details className="ak-listing-options" open={!!p.id}>
              <summary>Product description</summary>
              <label>
                Description
                <textarea
                  name="description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={mobile ? 4000 : undefined}
                  placeholder="What will buyers get?"
                />
              </label>
              <ListingAssistant
                onCategory={setPath}
                onDescription={setDescription}
              />
            </details>
            <fieldset hidden={mobile} disabled={mobile} className="ak-fields">
              <details className="ak-listing-options" open={!!p.variants}>
                <summary>Product versions (optional)</summary>
                <label>
                  One version per line
                  <textarea name="variants" defaultValue={p.variants} />
                </label>
              </details>
              <label>
                {selectedFile || p.filename
                  ? "Buyer instructions (optional)"
                  : user.canSell
                    ? "Content or upload a file above"
                    : "Buyer content (optional for drafts)"}
                <textarea
                  name="body"
                  required={user.canSell && !selectedFile && !p.filename}
                  rows="3"
                  defaultValue={p.body}
                  placeholder="Content delivered after purchase"
                />
              </label>
              {user.canSell && (
                <Button type="submit" disabled={busy}>
                  {p.published ? "Save changes" : "Publish product"}
                </Button>
              )}
              <button
                className={!user.canSell ? "ak-cta" : ""}
                type="submit"
                name="saveDraft"
                formNoValidate
                value="1"
                disabled={busy}
              >
                {p.published ? "Unpublish and save draft" : "Save draft"}
              </button>
            </fieldset>
            {mobile && (
              <>
                {stores.length > 0 && (
                  <Delivery
                    {...{ stores, store, setStore, canPublish }}
                    product={p}
                  />
                )}
                {canPublish ? (
                  <>
                    {hosted && !linked && (
                      <small>
                        You can accept payments now. Earnings stay on hold until
                        you link your payout wallet.
                      </small>
                    )}
                    {paused && (
                      <small>
                        Only the listing and preview will be public. The full
                        file stays locked until a buyer pays. To receive
                        payments, link your wallet when Mobile Money is
                        available.
                      </small>
                    )}
                    <Button type="submit" disabled={busy}>
                      {paused
                        ? "Publish listing"
                        : "Publish and get share link"}
                    </Button>
                  </>
                ) : !user.canSell ? null : unavailable ? (
                  <small>
                    {wallet?.suspended
                      ? "Your wallet is suspended. Publishing is paused."
                      : "No delivery store is available. You can save a draft."}
                  </small>
                ) : (
                  <a className="ak-cta" href="#payout-wallet">
                    Link wallet to publish
                  </a>
                )}
                <button
                  type="submit"
                  className={canPublish ? "ug-link" : ""}
                  disabled={busy}
                  name="saveDraft"
                  value="1"
                  formNoValidate
                >
                  Save draft
                </button>
              </>
            )}
          </fieldset>
        </fieldset>
        {error}
        {progress && <span role="status">{progress}</span>}
      </Form>
      {!lms && user.canSell && mobile && !paused && !unavailable && !linked && (
        <div id="payout-wallet">
          <Connect
            mode={mode}
            hosted={hosted}
            onLinked={() => setLinked(true)}
          />
        </div>
      )}
    </>
  );
}
