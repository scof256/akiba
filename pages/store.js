import dynamic from "next/dynamic";
import { Menu, ChevronDown } from "lucide-react";
import { StoreHead } from "../components/ShareHead";
import { load } from "../lib/store";
const Uganda = dynamic(() => import("../components/Uganda"));
const Shop = dynamic(() => import("../components/Shop"));
const Business = dynamic(() => import("../components/Business"));
const Account = dynamic(() => import("../components/Account"));
import Marketplace, { Header, Footer } from "../components/Marketplace";
export async function getServerSideProps(ctx) {
  return load(ctx);
}
const menu = [
  ["UGX wallet", "/wallet"],
  ["Publish in UGX", "/create"],
  ["Dashboard", "/dashboard"],
  ["Events", "/events/manage"],
  ["Products", "/products"],
  ["Customers", "/customers"],
  ["Sales", "/dashboard/sales"],
  ["Earnings and KYC", "/earnings"],
  ["Payouts", "/payouts"],
  ["Analytics", "/dashboard/audience"],
  ["Churn", "/dashboard/churn"],
  ["Followers", "/followers"],
  ["Emails", "/emails"],
  ["Workflows", "/workflows"],
  ["Discounts", "/checkout/discounts"],
  ["Upsells", "/checkout/upsells"],
  ["Affiliates", "/affiliates"],
  ["Collaborators", "/collaborators"],
  ["Widgets", "/widgets"],
  ["Piracy reports", "/dashboard/piracy_reports"],
  ["Settings", "/settings"],
  ["Help", "/help"],
];
const settings = [
  ["Settings", "/settings"],
  ["Profile", "/profile"],
  ["Security", "/settings/password"],
  ["Team", "/settings/team"],
  ["Payout method", "/settings/payments"],
  ["Social connections", "/settings/social_connections"],
  ["Advanced", "/settings/advanced"],
];
export default function Store(props) {
  const { view, user } = props;
  if (
    [
      "review",
      "create",
      "wallet",
      "vault",
      "home",
      "discover",
      "saved",
      "product",
      "preview",
    ].includes(view)
  )
    return (
      <div className="akiba">
        <StoreHead {...props} title={rowsTitle(props)} />
        <Header {...{ view, user }} reviewer={props.reviewer} />
        <main className="ak-wrap">
          {["review", "create", "wallet", "vault"].includes(view) ? (
            <Uganda {...props} />
          ) : (
            <Marketplace {...props} />
          )}
        </main>
        <Footer />
      </div>
    );
  const account = [
    "settings",
    "profile",
    "creator",
    "social_connections",
    "advanced",
    "password",
  ].includes(view);
  const shop = [
    "products",
    "edit",
    "checkout",
    "library",
    "wishlists",
  ].includes(view);
  const seller =
    user &&
    !["checkout", "creator", "library", "wishlists", "charge"].includes(view);
  const Component = account ? Account : shop ? Shop : Business;
  return (
    <div className="akiba">
      <StoreHead {...props} title={rowsTitle(props)} />
      <Header {...{ view, user }} reviewer={props.reviewer} />
      <div className={"store ak-store " + (seller ? "seller" : "")}>
        {seller && (
          <details className="ak-mobile-tools">
            <summary>
              <Menu size={18} /> Creator tools <ChevronDown size={18} />
            </summary>
            <nav>
              {menu.map(([title, href]) => (
                <a key={href} href={href}>
                  {title}
                </a>
              ))}
            </nav>
          </details>
        )}
        {seller && (
          <aside className="sidebar">
            <a href="/dashboard">Creator tools</a>
            {menu.map(([title, href]) => (
              <a
                key={href}
                className={href.split("/").pop() === view ? "active" : ""}
                href={href}
              >
                {title}
              </a>
            ))}
          </aside>
        )}
        <div className="min-w-0">
          <main>
            {seller && (account || ["team", "payments"].includes(view)) && (
              <div className="chips">
                {settings.map(([label, path]) => (
                  <a href={path} key={path}>
                    {label}
                  </a>
                ))}
              </div>
            )}
            <Component {...props} />
          </main>
        </div>
      </div>
    </div>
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
