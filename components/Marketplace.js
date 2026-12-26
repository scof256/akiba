import SaleAlerts from "./SaleAlerts";
import { useCategories } from "./CategoryContext";
import { useEffect, useState, useRef } from "react";
import { Button } from "@openuidev/react-ui/Button";
import { Input } from "@openuidev/react-ui/Input";
import {
  ArrowRight,
  Bookmark,
  Camera,
  BookOpen,
  GraduationCap,
  Sprout,
  Headphones,
  House,
  Compass,
  Ticket,
  ShoppingBag,
  ShoppingCart,
  Plus,
  CircleUserRound,
  Search,
  LayoutGrid,
  List,
  UserRound,
  ChevronDown,
  X,
  ArrowLeft,
  LockKeyhole,
  Play,
  Pause,
} from "lucide-react";
import { storeKeys, examples, ugx } from "../lib/market";
import { Preview, MobileBuy } from "./Uganda";
import { sharePath } from "../lib/uganda";
import { money } from "../lib/price";
import { categoryMedia } from "../lib/categories";
import { Browse, Filters, Hidden } from "./Discovery";
import { Form } from "./Shared";

const icons = [GraduationCap, Sprout, BookOpen, Headphones, Camera, House];
const links = [
  ["/", "Home", House, ["home"]],
  ["/discover", "Explore", Compass, ["discover", "product", "preview"]],
  ["/events", "Events", Ticket, ["events"]],
  ["/vault", "Vault", ShoppingBag, ["library", "vault"]],
  ["/saved", "Saved", Bookmark, ["saved", "wishlists"]],
];

export function Brand() {
  return (
    <a href="/" className="ak-brand">
      <img src="/images/akiba.svg" width="38" height="42" alt="" />
      AKIBA
    </a>
  );
}

export function Header({ user, view, reviewer }) {
  const [count, setCount] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const menu = useRef(null);
  useEffect(() => {
    fetch("/cart_items_count")
      .then((r) => r.json())
      .then((d) => setCount(d.cart_items_count || 0))
      .catch(() => {});
  }, [view, user]);
  useEffect(() => {
    if (!expanded) return;
    function dismiss(event) {
      if (
        event.key === "Escape" ||
        (event.type === "pointerdown" && !menu.current?.contains(event.target))
      )
        setExpanded(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", dismiss);
    };
  }, [expanded]);
  const create = user
    ? "/create"
    : view === "sell"
      ? "/login?next=/dashboard"
      : "/sell";
  const nav = links.map(([href, name, Icon, views]) => (
    <a
      key={name}
      href={href}
      aria-current={views.includes(view) ? "page" : undefined}
    >
      <Icon size={19} />
      {name}
    </a>
  ));
  return (
    <>
      <header className="ak-header">
        <div className="ak-wrap">
          <Brand />
          <nav aria-label="Marketplace">{nav}</nav>
          <div className="ak-actions">
            {user && <SaleAlerts key={user.id} member={user.id} />}
            <a
              className="ak-cart"
              href="/checkout"
              aria-label={"Cart, " + count + " items"}
            >
              <ShoppingCart size={23} />
              {count > 0 && <span>{count}</span>}
            </a>
            <span className="ak-divider" />
            <div className="ak-account" ref={menu}>
              <button
                aria-label="Account menu"
                onClick={() => setExpanded(!expanded)}
                aria-expanded={expanded}
              >
                <span>
                  <UserRound size={20} />
                </span>
                <ChevronDown size={16} />
              </button>
              {expanded && (
                <div className="ak-menu">
                  {user ? (
                    <>
                      <small className="ak-identity">
                        Signed in as {user.email}
                      </small>
                      <a href="/dashboard">Vendor dashboard</a>
                      <a href="/products">My products</a>
                      <a href="/events/manage">My events</a>
                      {reviewer && (
                        <>
                          <a href="/admin/categories">Manage categories</a>
                          <a href="/admin/packages">Manage packages</a>
                          <a href="/support?queue=1">Support inbox</a>
                        </>
                      )}
                      <a href="/premium">Premium promotions</a>
                      <a href="/support">Vendor support</a>
                      <a href="/wallet">Mobile Money wallet</a>
                      <a href="/profile">My profile</a>
                      <a href="/settings">Settings</a>
                      <Form action="logout" label="Log out" />
                    </>
                  ) : (
                    <>
                      <a
                        href={
                          view === "sell" ? "/login?next=/dashboard" : "/login"
                        }
                      >
                        Sign in
                      </a>
                      <a
                        href={
                          view === "sell"
                            ? "/signup?next=/dashboard"
                            : "/signup"
                        }
                      >
                        Create account
                      </a>
                    </>
                  )}
                  <a href="/earn">Earn with referrals</a>
                  <a href="/events/tickets">My tickets</a>
                  {!user && <a href="/events/manage">Manage events</a>}
                  <a href="/saved">Saved products</a>
                  <a href="/library">USD orders</a>
                  <a href="/help">Help center</a>
                </div>
              )}
            </div>
            <a
              className="ak-cta"
              href={user && view !== "dashboard" ? "/dashboard" : create}
            >
              {user && view !== "dashboard" ? (
                <LayoutGrid size={18} />
              ) : (
                <Plus size={19} />
              )}
              {user
                ? view === "dashboard"
                  ? "Create"
                  : "Dashboard"
                : "Start selling"}
            </a>
          </div>
        </div>
      </header>
      <nav className="ak-dock" aria-label="Mobile navigation">
        {nav.slice(0, 2)}
        <a href={create} className="ak-plus">
          <span>
            <Plus size={23} />
          </span>
          {user ? "Create" : "Start selling"}
        </a>
        {nav.slice(2, 4)}
      </nav>
    </>
  );
}

function SearchBar({ search = "", category, sort, filters }) {
  return (
    <form action="/discover" role="search" className="ak-search">
      <Search size={21} />
      <Input
        type="search"
        aria-label="Search marketplace"
        id="search"
        name="query"
        defaultValue={search}
        placeholder="Search products, creators, courses…"
      />
      <Hidden values={{ category, sort, ...filters }} />
      <Button size="large" type="submit" aria-label="Search">
        <span>Search</span>
        <ArrowRight size={19} />
      </Button>
    </form>
  );
}

function CategoryTiles() {
  const { rows, styleFor } = useCategories();
  return (
    <section className="ak-section">
      <div className="ak-heading">
        <h2>Categories</h2>
        <a href="/discover?categories=all">
          See all <ArrowRight />
        </a>
      </div>
      <div className="ak-categories">
        {rows
          .filter((r) => r.featured)
          .map(({ path, name, subtitle, icon, image }) => {
            const section = styleFor(path);
            const Icon = icons[storeKeys.indexOf(section)] || BookOpen;
            return (
              <a
                className={"ak-tile " + (section || "scholar")}
                href={"/discover?category=" + encodeURIComponent(path)}
                key={path}
              >
                <span>
                  {icon || image ? (
                    <img src={categoryMedia(icon || image)} alt="" />
                  ) : (
                    <Icon size={29} strokeWidth={1.9} />
                  )}
                </span>
                <div>
                  <strong>{name}</strong>
                  {subtitle && <small>{subtitle}</small>}
                </div>
              </a>
            );
          })}
      </div>
    </section>
  );
}

export function Cover({ item }) {
  const section = useCategories().styleFor(item.category);
  if (item.sample)
    return (
      <div
        role="img"
        aria-label={item.title}
        className="ak-art"
        style={{
          backgroundPosition:
            (item.art % 2 ? "99.5%" : "0.5%") +
            " " +
            [0.25, 50, 99.75][Math.floor(item.art / 2)] +
            "%",
        }}
      />
    );
  if (item.cover)
    return (
      <img
        className="ak-art"
        alt={item.title}
        referrerPolicy="no-referrer"
        src={item.cover}
      />
    );
  const Icon = icons[storeKeys.indexOf(section)] || BookOpen;
  return (
    <div className={"ak-art ak-blank " + (section || "shamba")}>
      <Icon size={76} strokeWidth={1.35} />
    </div>
  );
}

function Save({ item, selected, toggle }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button
        className="ak-bookmark"
        type="button"
        aria-pressed={selected}
        aria-label={(selected ? "Unsave " : "Save ") + item.title}
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          setError(false);
          try {
            await toggle(item, selected);
          } catch {
            setError(true);
          } finally {
            setSaving(false);
          }
        }}
      >
        <Bookmark size={19} fill={selected ? "currentColor" : "none"} />
      </button>
      {error && (
        <span className="ak-alert" role="alert">
          Couldn’t save. Try again.
        </span>
      )}
    </>
  );
}
function CatalogCard({ item, selected, toggle }) {
  const { categoryName } = useCategories();
  const section = useCategories().styleFor(item.category);
  return (
    <article className="ak-card">
      <a
        href={
          item.sample
            ? "/preview/" + item.id
            : item.slug
              ? sharePath(item.handle, item.slug, item.id)
              : "/l/" + item.id + "?ref=discover"
        }
      >
        <div className="ak-frame">
          <Cover item={item} />
          {item.sponsored && <span className="ak-sponsored">Sponsored</span>}
          {item.id === "afro-fusion" && (
            <span className="ak-play">
              <Play size={17} fill="white" />
            </span>
          )}
        </div>
        <div className="ak-card-content">
          <span className={"ak-tag " + (section || "shamba")}>
            {categoryName(item.category) || item.kind}
          </span>
          <h3>{item.title}</h3>
          <p>{item.creator || "AKIBA creator"}</p>
          <strong>
            {item.sample
              ? ugx(item.options[0][2])
              : item.slug
                ? ugx(item.price)
                : item.price
                  ? money(item.price)
                  : "Free"}
            {item.kind === "membership" ? "/mo" : ""}
          </strong>
        </div>
      </a>
      <Save item={item} selected={selected} toggle={toggle} />
    </article>
  );
}

function Explore({
  search,
  category,
  sort,
  filters,
  showCategories,
  list,
  setList,
  rows,
}) {
  const { categoryName } = useCategories();
  const current = { query: search, category, sort, filters };
  return (
    <>
      <div className="ak-explore">
        <h1>Explore</h1>
        <SearchBar {...{ search, category, sort, filters }} />
      </div>
      <Browse {...current} showCategories={showCategories} />
      <Filters {...current} />
      <div className="ak-heading ak-results">
        <h2>
          {search
            ? "Results for “" + search + "”"
            : categoryName(category) || "All products"}{" "}
          <small>({rows.length})</small>
        </h2>
        <div>
          <select
            aria-label="Sort products"
            value={sort}
            onChange={(e) => {
              const url = new URL(location.href);
              url.searchParams.set("sort", e.target.value);
              location.assign(url);
            }}
          >
            <option value="recent">Newest</option>
            <option value="price">Lowest price</option>
            <option value="highest">Highest price</option>
          </select>
          <button
            aria-label={list ? "Grid view" : "List view"}
            onClick={() => setList(!list)}
          >
            {list ? <LayoutGrid /> : <List />}
          </button>
        </div>
      </div>
      {sort !== "recent" && !filters.currency && (
        <p className="ak-caption">Prices are sorted within each currency.</p>
      )}
    </>
  );
}

export default function Marketplace(props) {
  const { view, rows, user, savedIds = [], firstName } = props;
  const [saved, setSaved] = useState(savedIds);
  const [local, setLocal] = useState([]);
  const [list, setList] = useState(false);
  useEffect(() => {
    try {
      const ids = JSON.parse(localStorage.getItem("akiba.examples") || "[]");
      if (Array.isArray(ids)) setLocal(ids);
    } catch {}
  }, []);
  const toggle = async (item, remove) => {
    const update = (ids) =>
      remove ? ids.filter((id) => id !== item.id) : [...ids, item.id];
    if (item.sample) {
      const next = update(local);
      localStorage.setItem("akiba.examples", JSON.stringify(next));
      setLocal(next);
      return;
    }
    if (!user) {
      location.assign("/login?product=" + item.id);
      return;
    }
    const response = await fetch("/api/wishlist", {
      method: "POST",
      headers: { Accept: "application/json" },
      body: new URLSearchParams({ id: item.id, remove: remove ? "1" : "" }),
    });
    if (!response.ok || response.redirected) throw Error("Unable to save");
    setSaved(update(saved));
  };
  const selected = (item) => (item.sample ? local : saved).includes(item.id);
  if (view === "preview" || view === "product")
    return <Detail {...props} selected={selected(rows[0])} toggle={toggle} />;
  const items =
    view === "saved"
      ? [...rows.filter(selected), ...examples.filter(selected)]
      : rows;
  const home = view === "home";
  return (
    <>
      {home && (
        <>
          <section className="ak-banner">
            <h1>
              Hello, {firstName || "creator"} <span>👋</span>
            </h1>
            <p>
              From Kampala to your phone. Discover study guides, house plans and
              more.
            </p>
            <SearchBar />
          </section>
          <a href="/earn" className="ak-earn-strip">
            <span>
              <strong>Earn with AKIBA</strong> · Share products and earn 10% on
              eligible sales
            </span>
            <ArrowRight size={20} />
          </a>
          <CategoryTiles />
          <a href="/events" className="ev-callout">
            <Ticket size={26} />
            <span>
              <strong>Events in Uganda</strong>
              <small>Find tickets or host an event</small>
            </span>
            <ArrowRight size={22} />
          </a>
        </>
      )}
      <section className="ak-section">
        {view === "discover" ? (
          <Explore {...props} list={list} setList={setList} />
        ) : (
          <div className="ak-heading">
            <h2>{home ? "Featured picks" : "Saved products"}</h2>
            <a href="/discover">
              {home ? "View all" : "Explore"}
              <ArrowRight />
            </a>
          </div>
        )}
        <div className={"ak-grid" + (list ? " ak-list" : "")}>
          {items.map((item) => (
            <CatalogCard
              key={item.id}
              item={item}
              selected={selected(item)}
              toggle={toggle}
            />
          ))}
        </div>
        {!items.length && (
          <div className="ak-empty">
            <h3>
              {view === "saved"
                ? "Your saved collection is empty"
                : "No products found"}
            </h3>
            <p>
              {view === "saved"
                ? "Use the bookmark on a product to save it here."
                : "Try another search or browse all categories."}
            </p>
            <a className="ak-cta" href="/discover">
              Explore products
            </a>
          </div>
        )}
        {items.some((item) => item.sample) && (
          <p className="ak-caption">Sample listings · Preview only</p>
        )}
      </section>
      {home && <Updates />}
    </>
  );
}

function Updates() {
  return (
    <section className="ak-section">
      <div className="ak-heading">
        <h2>Creator guides</h2>
        <a href="/help">
          View all
          <ArrowRight />
        </a>
      </div>
      <div className="ak-guides">
        {[
          [
            "Getting started",
            "Publish your first digital product",
            "/create",
            BookOpen,
          ],
          [
            "Payouts",
            "How creators get paid",
            "/help/article/13-getting-paid",
            ShoppingBag,
          ],
          ["Resources", "Browse the help center", "/help", Compass],
        ].map(([label, title, path, Icon]) => (
          <a href={path} key={path}>
            <Icon />
            <div>
              <small>{label}</small>
              <h3>{title}</h3>
            </div>
            <ArrowRight size={18} />
          </a>
        ))}
      </div>
    </section>
  );
}

function Music() {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  return (
    <div className="ak-player">
      <audio
        src="/afro-fusion.mp3"
        preload="metadata"
        ref={audio}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.target.currentTime)}
      />
      <button
        aria-label={playing ? "Pause demo" : "Play demo"}
        onClick={() => (playing ? audio.current.pause() : audio.current.play())}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <div className="ak-wave">
        {Array.from({ length: 62 }, (_, i) => (
          <i
            key={i}
            style={{
              height:
                18 +
                Math.abs(Math.sin(i * 8.27) * Math.cos(i * 0.22)) * 82 +
                "%",
              background: i / 62 < time / 16 ? "#ffab55" : "#fff9",
            }}
          />
        ))}
        <input
          type="range"
          min="0"
          max="16"
          step=".1"
          value={time}
          aria-label="Seek demo"
          onChange={(e) => (audio.current.currentTime = Number(e.target.value))}
        />
      </div>
      <span>0:{String(Math.floor(time)).padStart(2, "0")} / 0:16</span>
    </div>
  );
}

function Detail({
  mobile,
  mode,
  wallet,
  origin,
  rows: [item],
  user,
  selected,
  toggle,
  code,
  referrer,
}) {
  const { categoryName } = useCategories();
  const options =
    item.options ||
    item.variants
      ?.split("\n")
      .filter(Boolean)
      .map((name) => [name, "", item.price]) ||
    [];
  const [choice, setChoice] = useState(item.id === "nansana" ? 1 : 0);
  const [qty, setQty] = useState(1);
  const price = item.sample
    ? ugx(options[choice][2])
    : !item.price
      ? "Free"
      : money(item.price * qty) + (item.kind === "membership" ? "/month" : "");
  const dialog = useRef(null);
  return (
    <section className={"ak-detail" + (item.sample ? " ak-demo" : "")}>
      <div className="ak-heading">
        <a href="/discover">
          <ArrowLeft />
          Explore
        </a>
        <strong>AKIBA {categoryName(item.category) || "Market"}</strong>
        <a href="/discover#search" aria-label="Search">
          <Search />
        </a>
      </div>
      <div className="ak-detail-grid">
        <div className="ak-media">
          <div className="ak-frame">
            <Cover item={item} />
            {item.sample && <span className="ak-sample">Sample listing</span>}
            <Save {...{ item, selected, toggle }} />
          </div>
          {mobile && <Preview {...{ item, mobile }} />}
          {item.id === "afro-fusion" && <Music />}
          {item.id === "nansana" && (
            <div className="ak-plan">
              <img src="/images/plan.svg" alt="Obscured floor plan" />
              <span>
                <LockKeyhole size={18} /> Floor plan preview
              </span>
            </div>
          )}
        </div>
        <div className="ak-info">
          <h1>{item.title}</h1>
          <div className="ak-author">
            <CircleUserRound size={20} />
            By{" "}
            {item.sample ? (
              item.creator
            ) : (
              <a href={"/creator/" + item.owner}>
                {item.creator || "AKIBA creator"}
              </a>
            )}
          </div>
          <p>{item.description}</p>
          {mobile ? (
            <MobileBuy
              {...{ item, mobile, user, wallet, mode, referrer, origin }}
            />
          ) : user && user.id === item.owner ? (
            <a className="ak-cta" href={"/products/" + item.id + "/edit"}>
              Edit product
            </a>
          ) : (
            <form
              method="post"
              action={item.sample ? undefined : "/api/add"}
              onSubmit={
                item.sample
                  ? (e) => {
                      e.preventDefault();
                      dialog.current.showModal();
                    }
                  : undefined
              }
            >
              {!item.sample && (
                <>
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="code" value={code} />
                  <input type="hidden" name="ref" value={referrer} />
                  <input
                    type="hidden"
                    name="variant"
                    value={options[choice]?.[0] || ""}
                  />
                </>
              )}
              {options.length > 0 && (
                <fieldset>
                  <legend>
                    {options.length === 1 ? "Includes" : "Choose a version"}
                  </legend>
                  {options.map(([name, info, value], i) => (
                    <label key={i} className="ak-option">
                      <input
                        type="radio"
                        name="tier"
                        checked={choice === i}
                        onChange={() => setChoice(i)}
                      />
                      <span>
                        {name}
                        {info && <small>{info}</small>}
                      </span>
                      <strong>
                        {item.sample
                          ? ugx(value)
                          : value
                            ? money(value)
                            : "Free"}
                      </strong>
                    </label>
                  ))}
                </fieldset>
              )}
              {!item.sample && item.kind !== "membership" && (
                <label className="ak-qty">
                  Quantity
                  <Input
                    type="number"
                    name="qty"
                    min={1}
                    max={99}
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value)}
                  />
                </label>
              )}
              <Button
                type="submit"
                className="ak-cta"
                size="large"
                iconLeft={<ShoppingCart size={20} />}
              >
                {item.sample ? "Preview checkout" : "Add to cart"} · {price}
              </Button>
            </form>
          )}
        </div>
      </div>
      {item.sample && (
        <dialog className="ak-check" ref={dialog} aria-label="Checkout preview">
          <div className="ak-heading">
            <h2>Checkout preview</h2>
            <button onClick={() => dialog.current.close()} aria-label="Close">
              <X />
            </button>
          </div>
          <h3>{item.title}</h3>
          <p>
            {options[choice][0]} · {options[choice][1]}
          </p>
          <div className="ak-heading">
            <strong>Total</strong>
            <strong>{price}</strong>
          </div>
          <p>
            This sample shows how a purchase looks. No payment or download is
            available.
          </p>
          <a className="ak-cta" href="/discover">
            Continue exploring
          </a>
        </dialog>
      )}
    </section>
  );
}

export function Footer() {
  return (
    <footer className="ak-wrap ak-footer">
      <Brand />
      <nav>
        {[
          ["About", "/about"],
          ["Pricing", "/pricing"],
          ["Help", "/help"],
          ["Privacy", "/privacy"],
          ["Terms", "/terms"],
        ].map(([label, url]) => (
          <a key={url} href={url}>
            {label}
          </a>
        ))}
      </nav>
    </footer>
  );
}
