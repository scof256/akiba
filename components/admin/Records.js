// Adapted from Gumroad's last web admin, MIT. See ADMIN.md for the source paths.
import { ExternalLink } from "lucide-react";
import { adminUrl } from "../../lib/admin-pages";
import { Seller, State, Stamp, price } from "./Shared";
const EmptyState = ({ message }) => (
  <div className="aa-empty">
    <h2>{message}</h2>
  </div>
);

const ProductMatch = ({ product }) => {
  const userName =
    product.user.name && product.user.name.length > 0
      ? product.user.name
      : `User ${product.user.external_id}`;

  return (
    <tr>
      <td className="aa-match">
        <span>{product.price_formatted}</span>
        <span>&bull;</span>
        <a
          href={adminUrl(product.section, product.external_id)}
          title={product.external_id}
        >
          {product.name}
        </a>
        {product.status === "published" && (
          <a
            href={product.long_url}
            target="_blank"
            rel="noreferrer noopener"
            aria-label="View listing"
          >
            <ExternalLink size={15} />
          </a>
        )}
      </td>

      <td>
        <Seller item={product}>{userName}</Seller>
        <small>
          <Stamp date={product.created_at} />
        </small>
      </td>
      <td>
        <State value={product.status} />
        {product.section === "products" && (
          <a
            className="pm-admin-link"
            href={adminUrl("products", product.external_id)}
            aria-label={"Manage " + product.name}
          >
            Manage →
          </a>
        )}
      </td>
    </tr>
  );
};

const AdminProductsMultipleMatches = ({ product_matches, section }) => {
  return (
    <table>
      <thead>
        <tr>
          <th>{section === "events" ? "Event" : "Product"}</th>
          <th>By</th>
          <th>Status</th>
        </tr>
      </thead>
      <tbody>
        {product_matches.map((product) => (
          <ProductMatch key={product.external_id} product={product} />
        ))}
      </tbody>
    </table>
  );
};

const UserList = ({ users }) => {
  return (
    <div className="aa-cards">
      {users.map((user) => (
        <UserCard key={user.external_id} user={user} />
      ))}
      {users.length === 0 && <EmptyState message="No users found." />}
    </div>
  );
};

const AdminPayout = ({ payout }) => (
  <div className="aa-panel">
    <div>
      <h3>
        <span>{payout.displayed_amount} to&nbsp;</span>
        <Seller item={payout}>{payout.seller}</Seller>
      </h3>

      <Stamp date={payout.created_at} />
    </div>

    <hr />

    <dl>
      <dt>External ID</dt>
      <dd>
        <a
          href={adminUrl("payouts", payout.external_id)}
          title={payout.external_id}
        >
          {payout.external_id}
        </a>
      </dd>

      <dt>Processor</dt>
      <dd>{payout.processor.toUpperCase()}</dd>

      <dt>State</dt>
      <dd>
        <State value={payout.status} />
      </dd>
      <dt>Due</dt>
      <dd>
        <Stamp date={payout.due} />
      </dd>
      <dt>Purchase</dt>
      <dd>
        <a href={adminUrl("purchases", payout.order_id)}>{payout.order_id}</a>
      </dd>
    </dl>
  </div>
);
const AdminPayouts = ({ payouts }) => (
  <>
    {payouts.map((payout) => (
      <AdminPayout key={payout.external_id} payout={payout} />
    ))}
  </>
);

function UserCard({ user }) {
  return (
    <article data-user-id={user.external_id} className="aa-list-row">
      <div>
        <a href={adminUrl("users", user.external_id)}>
          {user.name || user.email}
        </a>
        <small>{user.name ? user.email : user.id}</small>
      </div>
      <State value={user.status} />
    </article>
  );
}
export function Records({ rows, section, viewer }) {
  if (!rows.length)
    return (
      <EmptyState
        message={
          "No " + (section === "activity" ? "changes" : section) + " found."
        }
      />
    );
  if (section === "users")
    return <UserList users={rows.map((u) => ({ ...u, external_id: u.id }))} />;
  if (section === "payouts")
    return (
      <div className="aa-cards">
        <AdminPayouts
          payouts={rows.map((p) => ({
            ...p,
            viewer,
            external_id: p.id,
            displayed_amount: price("UGX", p.amount),
            created_at: p.created,
            processor: p.network,
          }))}
        />
      </div>
    );
  if (section === "products" || section === "events")
    return (
      <AdminProductsMultipleMatches
        section={section}
        product_matches={rows.map((p) => ({
          ...p,
          viewer,
          section,
          external_id: p.id,
          name: p.title,
          user: { name: p.seller, external_id: p.owner },
          created_at: p.created,
          long_url: (section === "events" ? "/events/" : "/l/") + p.id,
          price_formatted:
            section === "events"
              ? p.booked + " / " + p.capacity + " booked"
              : price(p.currency, p.price),
        }))}
      />
    );
  if (section === "activity")
    return (
      <div className="aa-cards">
        {rows.map((r) => (
          <article className="aa-panel" key={r.id}>
            <div className="aa-row">
              <strong>{r.action}</strong>
              <Stamp date={r.created} />
            </div>
            <p>{r.reason}</p>
            <small>
              {r.actor || "Initial setup"} · {r.subject}
            </small>
          </article>
        ))}
      </div>
    );
  return (
    <Purchases
      purchases={rows.map((p) => ({
        ...p,
        external_id: p.id,
        formatted_display_price: price(p.currency, p.amount),
        created_at: p.created,
      }))}
    />
  );
}
function Purchases({ purchases }) {
  return (
    <table>
      <thead>
        <tr>
          <th>Purchase</th>
          <th>By</th>
          <th>State</th>
        </tr>
      </thead>
      <tbody>
        {purchases.map((purchase) => (
          <tr key={purchase.external_id}>
            <td>
              <a href={adminUrl("purchases", purchase.external_id)}>
                {purchase.formatted_display_price} · {purchase.title}
              </a>
              <small>{purchase.detail}</small>
            </td>
            <td>
              {purchase.customer}
              <small>
                <Stamp date={purchase.created_at} />
              </small>
            </td>
            <td>
              <State value={purchase.status} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
