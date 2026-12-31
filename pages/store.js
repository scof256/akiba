import { SellerHome } from "../components/SellerHome";
import Workspace from "../components/Workspace";
import { StoreHead } from "../components/ShareHead";
import { load } from "../lib/store";
import Admin from "../components/admin/Layout";
import Uganda from "../components/Uganda";
import Checkout from "../components/Checkout";
import Shop from "../components/Shop";
import Business from "../components/Business";
import Account from "../components/Account";
import Marketplace, { Header, Footer } from "../components/Marketplace";
export async function getServerSideProps(ctx) {
  return load(ctx);
}
const customerViews = new Set([
  "library",
  "wishlists",
  "vault",
  "saved",
  "charge",
  "settings",
  "password",
  "advanced",
]);
const publicViews = new Set([
  "home",
  "discover",
  "product",
  "preview",
  "checkout",
  "creator",
]);
const parents = {
  create: "products",
  edit: "products",
  wishlists: "saved",
  social_connections: "profile",
};
export default function Store(props) {
  const { view, user } = props;
  if (view === "review")
    return (
      <Admin user={user} section="review" title="Marketplace review">
        <Uganda {...props} />
      </Admin>
    );
  const market = ["home", "discover", "saved", "product", "preview"].includes(
    view,
  );
  const mobileMoney = view === "vault" || view === "wallet";
  const account = [
    "settings",
    "profile",
    "creator",
    "social_connections",
    "advanced",
    "password",
  ].includes(view);
  const shop = ["products", "edit", "create", "library", "wishlists"].includes(
    view,
  );
  const Component = account ? Account : shop ? Shop : Business;
  const head = (
    <StoreHead
      {...props}
      title={
        view === "dashboard" ? "Vendor dashboard | AKIBA" : rowsTitle(props)
      }
    />
  );
  const content = props.drafts ? (
    <SellerHome {...props} />
  ) : view === "checkout" ? (
    <Checkout {...props} />
  ) : market || mobileMoney ? (
    <main className="ak-wrap">
      {mobileMoney ? <Uganda {...props} /> : <Marketplace {...props} />}
    </main>
  ) : (
    <div className="store ak-store">
      <main>
        <Component {...props} />
      </main>
    </div>
  );
  if (!user || publicViews.has(view)) {
    return (
      <div className="akiba">
        {head}
        <Header view={view} user={user} />
        {content}
        <Footer />
      </div>
    );
  }
  const customer =
    customerViews.has(view) || (view === "wallet" && !user.canSell);
  const active = parents[view] || view;
  return (
    <Workspace
      user={user}
      area={customer ? "Customer" : "Vendor"}
      active={active}
    >
      {head}
      {content}
    </Workspace>
  );
}
function rowsTitle({ view, rows }) {
  const name =
    {
      home: "Africa’s creator marketplace",
      product: rows[0]?.title,
      preview: rows[0]?.title,
      discover: "Explore",
      library: "My orders",
    }[view] || view.replaceAll("_", " ");
  return name[0].toUpperCase() + name.slice(1) + " | AKIBA";
}
