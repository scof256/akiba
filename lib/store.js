import { productCheckout } from "./product-checkout";
import { performance, referralLanding } from "./referrals";
import { promotionsReady } from "./promotions";
import { rowsFor as courseRows } from "./scholar/read";
import { publicCategories } from "./category-data";
import { requestedPage } from "./return-path.mjs";
import { databaseConfigured } from "./database-config.mjs";
import { can } from "./permissions";
import { reviewQueue } from "./review";
import { device, walletData, vaultData, walletFor } from "./vault";
import {
  collectionMethods,
  hostedCheckout,
  paymentMode,
  allowedStores,
} from "./ak-config";
import { examples } from "./market";
import { discoveryOptions, discoveryQuery, sampleResults } from "./discovery";
import { configured } from "./mail";
import { canEdit } from "./team";
import { member, query, guest } from "./db";
import { catalog, columns, cartLines } from "./catalog";
import { demo, origin } from "./payments";
import { shareOrigin } from "./app-origin.mjs";
export async function load({ req, res, query: q }) {
  res.setHeader("Cache-Control", "private, no-store");
  const user = await member(req);
  const view = String(q.view || "discover"),
    id = String(q.id || ""),
    search = String(q.query || ""),
    category = String(q.category || "").slice(0, 1601);
  const visitor = !user && view === "library" ? await guest(req) : null;
  if (
    !user &&
    !visitor &&
    ![
      "vault",
      "home",
      "preview",
      "saved",
      "discover",
      "product",
      "creator",
      "checkout",
      "widgets",
      "charge",
    ].includes(view)
  ) {
    const next = requestedPage(view, q);
    return {
      redirect: {
        destination: next
          ? "/login?next=" + encodeURIComponent(next)
          : "/login",
        permanent: false,
      },
    };
  }
  const workspace = ["dashboard", "create", "products", "edit"].includes(view);
  const sellerOnly = [
    "profile",
    "social_connections",
    "payments",
    "team",
    "widgets",
    "sales",
    "customers",
    "payouts",
    "affiliates",
    "collaborators",
    "followers",
    "emails",
    "workflows",
    "churn",
    "audience",
    "discounts",
    "upsells",
    "taxes",
    "piracy_reports",
  ].includes(view);
  if (
    user &&
    ((workspace && !user.roles.includes("vendor")) ||
      (sellerOnly && !user.canSell))
  )
    return {
      redirect: {
        destination:
          user.vendorStatus === "suspended" ? "/account" : "/account?apply=1",
        permanent: false,
      },
    };
  const state = {
    mode: paymentMode(),
    hosted: hostedCheckout(),
    methods: collectionMethods(),
    stores: allowedStores(),
    now: Date.now(),
    user,
    view,
    id,
    search,
    category,
    rows: [],
    mail: configured(),
    demo: demo(),
    paid: !!process.env.STRIPE_SECRET_KEY,
    origin: [
      "create",
      "edit",
      "wallet",
      "product",
      "home",
      "discover",
      "preview",
      "creator",
    ].includes(view)
      ? shareOrigin(req.headers)
      : origin(),
    code: String(q.code || ""),
    referrer: String(q.ref || ""),
  };
  if (
    [
      "home",
      "saved",
      "discover",
      "edit",
      "create",
      "product",
      "preview",
    ].includes(view)
  ) {
    state.categoryRows = await publicCategories();
    if (view === "create" || view === "edit")
      state.stores = state.stores.filter((key) =>
        state.categoryRows.some((c) => c.path === key),
      );
  }

  const owner = user?.id || visitor?.id;
  const mine = (deleted = false) =>
    query(
      `SELECT ${columns},CASE WHEN ak.preview='' THEN 1 ELSE 0 END AS mobile_draft,
        trash.setting AS deleted_by, CASE WHEN h.name IS NULL THEN 0 ELSE 1 END AS blocked
        FROM ${catalog}
        LEFT JOIN ak_runtime trash ON trash.name='deleted:products:'||p.id
        LEFT JOIN ak_runtime h ON h.name='hold:products:'||p.id
        WHERE p.owner=$1 AND trash.name IS ${deleted ? "NOT " : ""}NULL ORDER BY p.created DESC`,
      owner,
    );
  const missing = { notFound: true };
  switch (view) {
    case "review":
      if (!can(user, "payments")) return missing;
      Object.assign(state, await reviewQueue());
      break;
    case "wallet":
      Object.assign(state, await walletData(user));
      break;
    case "create":
      state.wallet = await walletFor(user);
      break;
    case "vault":
      if (databaseConfigured())
        state.rows = await vaultData(user, device(req, res));
      break;
    case "preview": {
      const sample = examples.find((item) => item.id === id);
      if (!sample) return missing;
      state.rows = [sample];
      break;
    }
    case "home":
    case "saved":
    case "discover": {
      state.showCategories = q.categories === "all";
      const configured = databaseConfigured();
      const saved = view === "saved";
      Object.assign(state, discoveryOptions(view === "discover" ? q : {}));
      if (user) {
        const [profile] = await query(
          "SELECT coalesce(nullif(pr.name,''),w.display_name) AS name FROM members m LEFT JOIN profiles pr ON pr.owner=m.id LEFT JOIN ak_wallets w ON w.member=m.id WHERE m.id=$1",
          user.id,
        );
        state.firstName = profile?.name?.trim().split(/\s+/)[0] || "";
        state.savedIds = (
          await query("SELECT product FROM saved WHERE member=$1", user.id)
        ).map((r) => r.product);
      }
      if (configured && (!saved || user)) {
        if (
          view === "discover" &&
          !state.showCategories &&
          (!state.filters.kind || state.filters.kind === "lms")
        ) {
          const limit = state.filters.kind === "lms" ? 24 : 3;
          const courses = await courseRows("catalog", user, search, 0, {
            category,
            categoryRows: state.categoryRows,
            filters: state.filters,
            sort: state.sort,
            limit,
          });
          state.courses = courses.slice(0, limit);
          state.moreCourses = courses.length > limit;
        }
        if (state.filters.kind === "lms") break;
        state.rows = await query(...discoveryQuery(state));
        if (
          !saved &&
          state.sort === "recent" &&
          state.rows.length &&
          (await promotionsReady())
        ) {
          const featured = await query(...discoveryQuery(state, true));
          if (featured.length) {
            const ids = new Set(featured.map((p) => p.id));
            state.rows = [
              ...featured.map((p) => ({ ...p, sponsored: true })),
              ...state.rows.filter((p) => !ids.has(p.id)),
            ];
          }
        }
      }
      if (
        !saved &&
        !state.rows.length &&
        (!configured ||
          !(await query("SELECT 1 FROM products WHERE published=1 LIMIT 1"))
            .length)
      )
        state.rows = sampleResults(state);
      break;
    }
    case "creator":
    case "social_connections":
    case "profile": {
      const who = view === "creator" ? id : owner;
      const [profile] = await query(
        "SELECT m.id,coalesce(nullif(pr.name,''),w.display_name) AS name,pr.bio,pr.website,pr.social FROM members m LEFT JOIN profiles pr ON m.id=pr.owner LEFT JOIN ak_wallets w ON w.member=m.id WHERE m.id=$1",
        who,
      );
      if (!profile) return missing;
      if (
        view === "creator" &&
        !(
          await query(
            "SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='hold:vendors:'||$1) AND (EXISTS(SELECT 1 FROM ak_vendor_applications WHERE member=$1 AND state='approved') OR EXISTS(SELECT 1 FROM products WHERE owner=$1 AND published=1))",
            who,
          )
        ).length
      )
        return missing;
      state.profile = profile;
      state.rows = await query(
        `SELECT ${columns} FROM ${catalog} WHERE p.owner=$1 AND p.published=1 ORDER BY p.created DESC`,
        who,
      );
      state.following =
        !!owner &&
        !!(
          await query(
            "SELECT 1 FROM follows WHERE owner=$1 AND member=$2",
            who,
            owner,
          )
        ).length;
      break;
    }
    case "products":
      state.deleted = q.status === "deleted";
      state.rows = await mine(state.deleted);
      if (state.deleted) break;
      state.courses = (
        await courseRows("studio", user, "", 0, { limit: 3 })
      ).slice(0, 3);
      if (!user.canSell) break;
      state.shared = await query(
        `SELECT DISTINCT ${columns},c.role FROM ${catalog} JOIN contacts c ON p.owner=c.owner JOIN grants g ON g.contact=c.id WHERE g.member=$1 AND c.kind IN ('team','collaborators') AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) ORDER BY p.created DESC`,
        owner,
      );
      break;
    case "widgets":
    case "piracy_reports":
    case "upsells":
      state.rows = owner ? await mine() : [];
      if (view === "piracy_reports")
        state.reports = await query(
          "SELECT * FROM reports WHERE owner=$1 ORDER BY created DESC",
          owner,
        );
      if (view === "upsells") state.rows = state.rows.filter((p) => !p.slug);
      if (view === "upsells")
        state.offers = await query(
          "SELECT * FROM upsells WHERE owner=$1",
          owner,
        );
      break;
    case "edit":
      if (id === "new") state.wallet = await walletFor(user);
      else {
        const [listing] = await query(
          "SELECT a.preview,a.voice,a.site,a.installments,CASE WHEN EXISTS(SELECT 1 FROM ak_runtime WHERE name='referral-off:' || p.id) THEN 0 ELSE 1 END AS referrals FROM ak_listings a JOIN products p ON p.id=a.product WHERE p.id=$1 AND p.owner=$2",
          id,
          owner,
        );
        if (listing) state.wallet = await walletFor(user);
        const editor = listing ? owner : await canEdit(owner, id);
        if (!editor || (!user.canSell && editor !== owner)) return missing;
        state.rows = await query(
          `SELECT ${columns},p.body,f.name AS filename FROM ${catalog} LEFT JOIN files f ON f.product=p.id WHERE p.id=$1 AND p.owner=$2
          AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id)`,
          id,
          editor,
        );
        if (!state.rows.length) return missing;
        if (listing) {
          const files = await query(
            "SELECT t.tier,t.amount,t.asset,a.filename FROM ak_tiers t JOIN ak_assets a ON a.id=t.asset WHERE t.product=$1 AND a.owner=$2 ORDER BY t.amount",
            id,
            owner,
          );
          Object.assign(state.rows[0], {
            managed: !!listing.preview,
            referrals: !!listing.referrals,
            voice: listing.voice,
            site: listing.site,
            installments: listing.installments,
            draftFiles: Object.fromEntries(files.map((f) => [f.tier, f])),
          });
        }
      }
      break;
    case "product":
    case "checkout": {
      if (view === "checkout" && !databaseConfigured()) {
        state.unavailable = true;
        break;
      }
      let productId = id;
      if (view === "product" && q.slug) {
        const [r] = await query(
          "SELECT p.id FROM ak_listings a JOIN products p ON p.id=a.product JOIN ak_wallets w ON w.member=p.owner WHERE a.slug=$1 AND w.handle=$2",
          String(q.slug),
          String(q.handle),
        );
        if (!r) return missing;
        state.id = productId = r.id;
      }
      if (user && view === "product")
        state.savedIds = (
          await query(
            "SELECT product FROM saved WHERE member=$1 AND product=$2",
            user.id,
            productId,
          )
        ).map((r) => r.product);
      if (productId) {
        state.rows = await query(
          `SELECT ${columns},1 AS qty,'' AS variant FROM ${catalog} WHERE p.id=$1 AND p.published=1`,
          productId,
        );
        const [p] = state.rows;
        if (!p) return missing;
        if (p.slug) {
          const browser = device(req, res);
          const referral = await referralLanding({
            browser,
            user,
            product: p.id,
            ref: state.referrer,
            record:
              view === "product" &&
              req.method === "GET" &&
              !/bot|crawl|spider|facebookexternalhit|WhatsApp/i.test(
                req.headers["user-agent"] || "",
              ) &&
              req.headers.purpose !== "prefetch",
          });
          state.referrer = referral.handle;
          const [listing] = await query(
            "SELECT a.installments,a.site,CASE WHEN a.voice IS NULL THEN 0 ELSE 1 END AS has_voice,f.kind,f.pages FROM ak_listings a JOIN ak_assets f ON f.id=a.preview WHERE a.product=$1",
            p.id,
          );
          const checkout = await productCheckout(p.owner, p.id);
          if (["platform", "restricted", "wallet"].includes(checkout))
            state.mode = "disabled";
          state.mobile = {
            checkout,
            hosted: state.hosted,
            methods: state.methods,
            referrals: referral.enabled,
            ...listing,
            tiers: await query(
              "SELECT tier,terms,amount FROM ak_tiers WHERE product=$1 ORDER BY amount",
              p.id,
            ),
          };
          if (view === "checkout") {
            const tier = q.tier
              ? state.mobile.tiers.find((t) => t.tier === q.tier)
              : state.mobile.tiers[0];
            if (!tier)
              return {
                redirect: {
                  destination: "/l/" + encodeURIComponent(p.id),
                  permanent: false,
                },
              };
            state.mobile.selected = tier.tier;
            state.mobile.fromCart = q.from === "cart";
            // Only restore an order for its buyer or its original guest browser.
            const [previous] = await query(
              `SELECT o.id,o.amount,o.mode,o.network,o.stage,o.status,r.setting AS method
               FROM ak_orders o LEFT JOIN ak_runtime r ON r.name='collection:'||o.id
               WHERE o.product=$1 AND o.tier=$2 AND (o.buyer=$3 OR (o.buyer IS NULL AND o.browser=$4))
                 AND o.mode=$5 AND o.stage IN ('full','deposit')
                 AND NOT EXISTS(SELECT 1 FROM ak_runtime s WHERE s.name='sandbox-result:'||o.id)
                 AND (o.id=$6 OR (o.status='pending' AND o.created>$7))
               ORDER BY CASE WHEN o.id=$6 THEN 0 ELSE 1 END, o.created DESC LIMIT 1`,
              p.id,
              tier.tier,
              user?.id || null,
              browser,
              state.mode,
              String(q.order || ""),
              Date.now() - 30 * 60000,
            );
            if (previous) state.mobile.previous = previous;
          } else state.wallet = await walletFor(user);
          break;
        }
      } else if (view === "checkout")
        state.rows = user || req.cookies.cart ? await cartLines(req, user) : [];
      else return missing;
      if (state.rows.length) {
        state.offers = await query(
          `SELECT ${columns} FROM ${catalog} JOIN upsells u ON u.offer=p.id WHERE u.product=$1 AND p.published=1 AND ak.slug IS NULL`,
          state.rows[0].id,
        );
      }
      break;
    }
    case "library":
      state.archived = q.archived === "1";
      state.rows = await query(
        `SELECT p.id,p.title,p.body,r.id AS receipt,r.amount AS price,r.customer,r.subscription,r.qty,r.variant,r.archived,CASE WHEN lower(f.name) LIKE '%.pdf' THEN 'pdf' WHEN f.name<>'' THEN 'file' END AS file_kind FROM receipts r JOIN products p ON p.id=r.product LEFT JOIN files f ON p.id=f.product WHERE r.buyer=$1 AND r.state='paid' AND ${id ? "r.id=$2 AND r.archived<>2" : "r.archived=$2"} ORDER BY r.created DESC`,
        owner,
        id || Number(state.archived),
      );
      if (id && !state.rows.length) return missing;
      state.messages = await query(
        "SELECT m.subject,m.body FROM inbox i JOIN messages m ON i.message=m.id WHERE recipient=$1 ORDER BY i.created DESC",
        owner,
      );
      break;
    case "wishlists":
      state.rows = await query(
        `SELECT ${columns} FROM ${catalog} JOIN saved s ON s.product=p.id WHERE s.member=$1 AND p.published=1`,
        owner,
      );
      break;
    case "dashboard":
    case "sales":
    case "payouts":
    case "payments":
    case "taxes":
    case "customers":
    case "churn":
    case "audience":
    case "charge":
      if (!owner) break;
      if (view === "dashboard" && !user.canSell) {
        const [products, events] = await Promise.all([
          query(
            "SELECT id,title FROM products WHERE owner=$1 AND published=0 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||products.id) ORDER BY created DESC LIMIT 5",
            owner,
          ),
          query(
            "SELECT id,title FROM ak_events WHERE owner=$1 AND state='draft' ORDER BY created DESC LIMIT 5",
            owner,
          ),
        ]);
        state.drafts = { products, events };
        break;
      }
      if (view === "dashboard") {
        const [products, events, mobile] = await Promise.all([
          query(
            `SELECT p.id,p.title,p.published,p.price,l.slug,l.preview
            FROM products p LEFT JOIN ak_listings l ON l.product=p.id
            WHERE p.owner=$1 AND NOT EXISTS(SELECT 1 FROM ak_runtime WHERE name='deleted:products:'||p.id) ORDER BY p.created DESC`,
            owner,
          ),
          query(
            `SELECT e.id,e.title,e.starts,e.ends,e.state,e.capacity,
            coalesce(sum(b.qty),0) AS tickets,coalesce(sum(b.amount),0) AS gross
            FROM ak_events e LEFT JOIN ak_bookings b ON b.event_id=e.id AND b.state='confirmed'
            WHERE e.owner=$1 GROUP BY e.id,e.title,e.starts,e.ends,e.state,e.capacity
            ORDER BY e.created DESC`,
            owner,
          ),
          performance(user, true),
        ]);
        const stats = new Map(mobile.products.map((item) => [item.id, item]));
        state.vendor = {
          events,
          ugxSales: mobile.total.gross,
          products: products.map(({ preview, slug, ...product }) => ({
            ...product,
            ugx: !!slug,
            managed: !!preview,
            sales: stats.get(product.id)?.sales || 0,
            gross: stats.get(product.id)?.gross || 0,
          })),
        };
        state.earnings = Number(
          (
            await query(
              "SELECT sum(amount) AS total FROM ak_transfers WHERE member=$1 AND status<>'cancelled'",
              owner,
            )
          )[0].total || 0,
        );
      }
      state.rows = await query(
        `SELECT p.title,r.*,coalesce(m.email,g.email) AS email FROM receipts r JOIN products p ON p.id=r.product LEFT JOIN members m ON m.id=r.buyer LEFT JOIN guests g ON g.id=r.buyer WHERE ${view === "charge" ? "r.buyer" : "p.owner"}=$1 ORDER BY r.created DESC`,
        owner,
      );
      if (view === "charge") break;
      state.connected = !!(
        await query("SELECT 1 FROM destinations WHERE owner=$1", owner)
      ).length;
      state.followers = await query(
        "SELECT m.email,f.created FROM follows f JOIN members m ON m.id=f.member WHERE f.owner=$1",
        owner,
      );
      break;
    case "followers":
      state.rows = await query(
        "SELECT m.email,f.created FROM follows f JOIN members m ON m.id=f.member WHERE f.owner=$1",
        owner,
      );
      break;
    case "team":
    case "affiliates":
    case "collaborators":
      if (view === "team" && q.invite) {
        const [invitation] = await query(
          "SELECT c.id,c.role,m.email AS creator FROM contacts c JOIN members m ON c.owner=m.id WHERE c.id=$1 AND c.email=$2 AND c.kind IN ('team','collaborators')",
          String(q.invite),
          user.email,
        );
        if (invitation) state.invitation = invitation;
        else state.unavailable = true;
      }
      state.rows = await query(
        "SELECT c.*, (SELECT count(*) FROM grants g WHERE g.contact=c.id) AS joined,(SELECT count(*) FROM receipts r JOIN products p ON r.product=p.id WHERE p.owner=c.owner AND r.referrer=c.id) AS conversions FROM contacts c WHERE owner=$1 AND kind=$2",
        owner,
        view,
      );
      break;
    case "discounts":
      state.rows = await query("SELECT * FROM discounts WHERE owner=$1", owner);
      break;
    case "emails":
    case "workflows":
      state.queued = Number(
        (
          await query(
            "SELECT count(*) AS n FROM outbox o JOIN messages m ON m.id=o.message JOIN mail_preferences a ON a.member=o.member AND a.owner=m.owner WHERE m.owner=$1 AND o.state='queued'",
            owner,
          )
        )[0].n,
      );
      state.rows = await query(
        "SELECT m.*,(SELECT count(*) FROM inbox i WHERE i.message=m.id) AS delivered FROM messages m WHERE owner=$1 AND kind=$2 ORDER BY created DESC",
        owner,
        view,
      );
      break;
    case "advanced":
      state.rows = await query(
        "SELECT expires FROM auth_sessions WHERE member=$1 AND expires>$2",
        owner,
        Date.now(),
      );
      break;
    case "settings":
    case "password":
      break;
    default:
      return missing;
  }
  return { props: state };
}
