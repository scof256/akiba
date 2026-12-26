# AKIBA

AKIBA is a standalone Next.js 16 marketplace for African creators. Home, Explore, Events, Vault, Saved and the creator tools share the same responsive interface. The design uses OpenUI React components, Lucide icons and locally bundled DM Sans.

## Event ticketing

Open [Events](/events) to browse or publish an event. Signed-in buyers can reserve free tickets, pay in UGX by Mobile Money and download individual QR passes from [My tickets](/events/tickets). [Manage events](/events/manage) covers sales, door staff, online admission, cancellation and refund tracking.

Before deployment, apply [the events migration](supabase/migrations/20260603000000_events.sql) after the two existing migrations. Configure an authenticated one-minute worker for payment recovery. See [the ticketing operations guide](EVENTS.md) for setup, payout timing, testing and launch checks.

## Explore and start selling

[Browse all categories](/discover?categories=all) searches the original 365 category paths alongside six local stores and their subcategories. A parent includes its descendants. Use Filters to narrow by product type, language, seller verification, price and currency. A range uses UGX unless USD is selected. Price ordering groups results by currency. Language and verification apply to listings with that information.

[Start selling](/sell) opens the seller page. [Create a vendor account](/signup?next=/dashboard) and [Sign in](/login?next=/dashboard) use WorkOS and return sellers to their [vendor dashboard](/dashboard). Existing members use their existing account. For AKIBA production, register `https://akiba.agents256.com/api/auth/callback` and set `APP_URL=https://akiba.agents256.com`. If Vercel supplies the older `akibaug.vercel.app` production alias, sign-in starts on the custom domain before setting its cookie. Other deployments use their configured origin.

The vendor dashboard shows product performance, event drafts, confirmed ticket bookings and separate USD and UGX sales totals. An organizer can make an event public before linking a wallet. Paid tickets require both Mobile Money and an active organizer wallet. Free bookings still work while payments are unavailable.

Apply [the support migration](supabase/migrations/20261226103547_vendor_support.sql) before deploying. Signed-in vendors can send private requests and read replies in [Vendor support](/support). Verified administrators configured in `AKIBA_REVIEWERS` can answer other users’ requests in the [support inbox](/support?queue=1). Replies are delivered in the app.

Vendors can select a protected file and an optional public cover directly on the product form. PDFs support up to 100 MiB in all currencies. Other files support up to 2 MiB for free or USD products and 100 MiB for paid UGX products. The editor reads the PDF header even when the phone supplies a generic filename. Large PDFs use the existing private chunk store. Free and USD downloads resolve the server-created asset reference only after checking access. Cover images can come from an HTTPS URL or a JPG, PNG or WebP file up to 10 MiB. Device covers are resized and re-encoded as WebP.

The optional listing assistant ranks categories using product details and optional reference notes on the device. Sellers can select up to three PDF, DOCX, TXT or Markdown files (5 MB per file). They can edit the extracted text before drafting. The assistant reads up to five pages per PDF and 6,000 characters in total. These references are separate from buyer downloads and are never submitted with the form. Check drafts for private information before applying them. When an English browser language model is already available, it can draft a description from the title, description, audience and included items. Other browsers assemble the supplied notes into editable text. No cloud key or model download is required. Sellers review and apply suggestions before saving. The assistant does not automatically read buyer files, paid content or wallet details.

## Affiliate network and sale alerts

[Earn with AKIBA](/earn) lists eligible published Mobile Money products. Joining is free. Link a wallet, pick a product and share its personal link. The existing split pays 80% to the vendor and 10% to the promoter on eligible referrals. AKIBA retains the remainder. Direct sales still pay the vendor 80%. USD contacts remain tracking-only.

- [My sales](/earn?view=vendor) shows direct and referred orders, product totals and promoter handles. Vendors can opt out when publishing or pause future referrals per product.
- [My referrals](/earn?view=affiliate) separates confirmed earnings from transfers sent, queued, held or failed. Deposits and balances count as one sale. Mobile Money payouts use the existing verified provider flow and require enabled live payouts.
- Apply [the referral migration](supabase/migrations/20261224185000_referrals.sql) after the vault migration to count unique browsers per link and remember a product’s most recent eligible referral for up to 30 days on that browser. Until then, links work on the referred page and visit counts are hidden. The visit table stores a hashed device identifier, product, affiliate and latest timestamp.
- The bell reads the latest 12 product payments and commissions from the signed-in account’s payment records. Visible pages refresh every 12 seconds. For live Mobile Money payments, Stripe purchases and subscription renewals, the server also attempts transactional email immediately when `RESEND_API_KEY`, `MAIL_FROM` and `APP_URL` are configured. Failed emails do not affect settlement. Test payments never trigger these emails.

## Optional vendor promotions

Standard listings have no subscription charge. Existing sales commissions apply on every plan. From [Products](/products), select **Promote a product** to feature one published listing. Up to two eligible products rotate at the top of Home and matching Explore results. Sponsored products appear once and follow marketplace filters. Explicit price ordering and Saved stay unchanged. Unpublished products lose placement. A card subscription keeps renewing until cancelled, even if a product is unpublished.

1. Apply [the promotions migration](supabase/migrations/20261224182000_vendor_promotions.sql) to the private AKIBA database. The app uses a privileged server connection. Local SQLite initializes automatically. Standard selling works without the migration.
2. Sign in with a verified address in `AKIBA_REVIEWERS` and open [Manage packages](/admin/packages). Enter a name, optional description and whole-shilling price for each weekly, monthly or yearly package you want to offer. Check **Show to vendors** and save to publish. Uncheck and save to pause new purchases. All packages start hidden, including after upgrading from environment prices. Changes affect new checkouts only. Existing checkouts and card renewals keep their original prices. The private vault tables store package settings in `ak_runtime` and an audit record in `ak_reviews`.
3. Mobile Money uses the existing collection gateway, verified callbacks and reconciliation. Each payment buys one period with manual renewal. This revenue goes to AKIBA with no seller payout or download. Check `ak_postings` for promotion entries. Use the local simulator to test approvals and declines.
4. For auto-renewing cards, configure `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `APP_URL`. Subscribe the existing signed `/api/stripe` endpoint to `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted` and `checkout.session.expired` alongside existing events. Verify recurring UGX checkout with the merchant's Stripe account in test mode. Paid invoices set the expiry, and sellers can stop renewal from [Premium](/premium). Check Stripe for card revenue.
5. Set `AKIBA_PREMIUM_ENABLED=1` to accept new subscriptions after configuring prices and test payments. Unset it to pause new checkouts. This does not cancel existing subscriptions. Use separate databases for testing and production.

## Category administration

After signing in with a verified WorkOS address in `AKIBA_REVIEWERS`, open [Manage categories](/admin/categories) from the account menu or [Marketplace review](/review). The existing reviewer role also manages wallets and disputes. Restrict this list to trusted administrators. Other accounts cannot open this page or change the catalog.

The [category migration](supabase/migrations/20261223113827_categories.sql) loads the 365 original paths, six local sections, 24 local subcategories and seven additional Education entries. The live source is `akiba.categories`. New installations should also apply the [listing store migration](supabase/migrations/20261223114444_listing_store.sql) so moving a listing preserves the original file delivery and licence rules. The server reads the current hierarchy on each page request. The archived taxonomy JSON is used for regression checks.

- Select **New category** for a root or choose a parent. Open an existing category to change its display name, description, order, visibility, icon or banner. Names can change without breaking the saved path. Lower order numbers appear first.
- **Feature on homepage** adds the category to Home and Explore shortcuts. Deactivating a parent hides its branch from discovery, new listings and category suggestions. Reactivating it preserves each child's own visibility. Direct product links and previous purchases are unaffected.
- Use **Move a product** to reassign an existing draft or published product. The count on each branch includes descendants. Only empty, unlinked categories can be deleted. The six delivery stores are protected.
- Icons and banners accept PNG, JPEG or WebP up to 500 KB and 16 megapixels. The server converts them to WebP before saving them in the private database.

## Marketplace previews

With an empty catalog, the marketplace shows six illustrative listings for Scholar, Shamba, Books, Beats, Shots and Build. Open [the house plan](/preview/nansana) to compare packages or [the drum kit](/preview/afro-fusion) to play a 16-second demo. Sample prices are in UGX. The preview dialog never initiates payment and sample bookmarks stay in the current browser.

Create and New product open the same editor. UGX is selected by default. Select USD beside the price for dollar listings and monthly memberships. The editor keeps the amounts separate. A price of zero uses free delivery. Sellers can save a private UGX draft and finish it later from Products. When Mobile Money is disabled, sellers can also publish a priced listing with a public preview. Sellers without a wallet share the permanent `/l/<id>` link and manage visibility in Wallet. Checkout requires an enabled gateway and an active seller wallet. When the gateway is enabled, link a wallet before publishing a paid UGX listing.

Once a creator publishes, the catalog shows live products. UGX listings use Mobile Money. USD products keep Stripe checkout, carts and memberships. Live bookmarks are linked to the signed-in account. The creator dashboard aggregates daily sales less platform fees in UTC. Check Stripe for actual payouts.

## Uganda marketplace

AKIBA connects a creator's WhatsApp audience to paid files, a buyer vault and a Mobile Money wallet. Scholar and Build lead the Kampala rollout. All six categories are available. To limit new UGX listings, set `AKIBA_STORES=scholar,build`. Existing listings, purchases, and the USD catalog remain accessible.

### Try a sale locally

1. Configure WorkOS as described below. With database URLs unset, run `AKIBA_SIMULATOR=1 SQLITE_FILE=uganda-demo.sqlite npm run dev`. The simulator runs only on local SQLite and uses fictional transactions. Never place production data in this file.
2. Visit `/create`. Sign in, select MTN or Airtel, enter a fictional number, use the displayed test code and choose a handle. Publish a Scholar PDF in whole shillings or supply three Build packages. A public audio introduction can be up to 60 seconds and 2 MiB. Packaging, rights, construction approvals, consultations and fulfillment of non-file services are the seller's responsibility.
3. Open the share link in another browser with a different test number. Approve or decline the simulated request. Check `/vault` for access and `/wallet` for transfer status. Signed-in orders follow the WorkOS account. Guest orders depend on a 30-day browser cookie. Keep this browser and its cookies through both payments. Use a signed-in account for longer access.
4. Link another account's wallet to test WhatsApp referrals. A sale of UGX 15,000 allocates 12,000 to the seller and 3,000 to AKIBA. A valid referral pays 1,500 out of AKIBA's share. Integer rounding remainders go to AKIBA. Seller and buyer self-referrals are excluded by account and phone.
5. Basic plans have an online page viewer. Standard provides a PDF or ZIP. Premium provides a ZIP. When enabled, the Premium 30% installment unlocks the first Basic page and the remaining 70% unlocks the archive. Direct PDF deliveries are stamped on every page. ZIP contents and audio are delivered unchanged. The app does not verify archive contents or enforce professional licensing.
6. Use **Save offline** on an eligible download and set a passphrase. The web vault uses IndexedDB, PBKDF2 and AES-256-GCM, with a 30-day app expiry. The service worker only caches the public offline shell. Exported downloads are plaintext. Copies can survive online revocation. A browser cannot enforce Android screenshot blocking or hardware-backed DRM.

### Operations and deployment

- Apply the migrations in order before deploying. Use separate databases for simulator, sandbox and live. The first Mobile Money write binds the database mode. Use the Vercel Node runtime. Files are split into 1 MiB requests and stored in the private schema as Base64. Upload limit is 100 MiB per asset. Generation and delivery currently assemble files in memory. Before scaling, test large files, render time, function memory, database capacity and mobile bandwidth on the actual hosting plan. Review scanning, retention of incomplete uploads and migration to private object storage.
- With no gateway token the Mobile Money path stays disabled. Set `PAWAPAY_TOKEN` for the pawaPay v2 sandbox. Validate both provider codes, prediction, limits, status fields, retries and customer prompts with the contracted provider. Wallet verification uses Africa's Talking (`AT_USERNAME`, `AT_API_KEY`) and can send real SMS even in gateway sandbox mode. Only use approved numbers. Never collect a PIN. WorkOS handles identity. The SMS code verifies the wallet phone.
- After merchant approval and end-to-end provider testing, use live credentials with `PAWAPAY_LIVE=1` on a clean production database. Outgoing payouts additionally require `AKIBA_LIVE_PAYOUTS=1`. Validate local data protection, AML/KYC, tax, refunds, reversal procedures and escrow obligations with qualified reviewers before handling real funds. Provider fees come out of operating margin. Payout timing depends on the provider.
- Buyers poll for confirmation every two seconds. An optional trusted relay can POST raw JSON containing `depositId`, `refundId` or `payoutId` to `/api/v1/webhooks/momo` with a hex HMAC-SHA256 of the bytes in `x-callback-signature` using `MOMO_CALLBACK_SECRET`. The relay must authenticate the upstream callback. Direct gateway signature formats require adaptation. A callback only triggers a new authenticated provider status lookup. The ledger, transfers and license are committed together after a match.
- Unverified creators' first three completed sales have a 24-hour payout hold. Set `AKIBA_REVIEWERS` to trusted verified WorkOS email addresses. Review registration numbers externally, then record decisions at `/review`. Reports from the vault pause unsubmitted transfers on that order. Upholding a case unpublishes the listing and revokes online access for that purchase. Review already submitted payouts, refunds and failed transfers with the provider manually. Revocation does not reverse settled payments.
- Set a strong `CRON_SECRET`. Vercel Cron requests `GET /api/v1/reconcile` at 22:00 UTC (01:00 Kampala). It checks 15 pending orders and up to 12 due transfers per call. Use a frequent authenticated scheduler for timely release, callback recovery and volume beyond these batches. Monitor the JSON response for unavailable providers, ledger imbalances and up to 100 unmatched entries. Compare with cumulative **settled** provider transactions by posting the following normalized body to the same route, in batches of up to 500 entries. Both methods require `Authorization: Bearer <CRON_SECRET>`. Replace the placeholder reference with the provider deposit, refund or payout UUID. Import statements using a trusted process. No external statements are fetched automatically.

```json
{"entries":[{"kind":"deposit","currency":"UGX","amount":15000,"reference":"<deposit UUID>"}]}
```

## Run the USD store locally

Use Node.js 24. Run the following commands in this directory.

```sh
npm ci
npm run dev
```

Open the site on port 3000. The default database is `akiba.sqlite`. To use a different file, set `SQLITE_FILE`. Existing Akiba orders are copied to the receipt ledger on startup. This does not import the Rails database.

After configuring WorkOS below, create a seller account and a USD product. Attach a PDF up to 100 MiB or another file up to 2 MiB, add any versions on separate lines and publish it. Visit the product from another browser, add it to the cart and check out. Guest purchases stay in the browser for 30 days. Sign up or log in with the same email on that device to claim them. Memberships require an account.

Free purchases work without payment credentials. Use `DEMO_CHECKOUT=1 SQLITE_FILE=demo.sqlite npm run dev` to simulate paid orders using disposable local data. Simulation is disabled on Vercel and with any PostgreSQL URL configured. After editing utility classes, run `npm run assets` to regenerate the stylesheet.

## WorkOS AuthKit

1. Copy [`.env.example`](.env.example) to `.env.local` and enter the client ID and API key from the same WorkOS environment. Generate `WORKOS_COOKIE_PASSWORD` with `openssl rand -hex 32`. Keep this value stable across instances. Rotating it invalidates sessions.
2. In WorkOS, enable AuthKit, require email verification and choose the login methods. Use these URLs for the local environment. For production, replace `http://localhost:3000` with the exact HTTPS origin in `APP_URL`.

   | WorkOS setting | Local URL |
   | --- | --- |
   | Redirect URI | `http://localhost:3000/api/auth/callback` |
   | Sign-in endpoint | `http://localhost:3000/login` |
   | Sign-out redirect | `http://localhost:3000/` |

3. Restart the server. Visit `/signup`, finish verification, then check that `/dashboard` loads. Sign out, then return through `/login`. Use the same hostname as `APP_URL` throughout the flow so the browser can return the state cookie. Configure a separate WorkOS environment and credentials for production.

AuthKit handles sign-in, registration and password recovery. Account routes require a verified email. Without credentials the sign-in endpoints return 503. There is no local password login. The browser holds an opaque HttpOnly cookie for up to 30 days. The server stores the sealed WorkOS session and checks it on authenticated requests. Settings → Advanced signs out other devices.

On an existing Akiba SQLite database, the first matching verified WorkOS email links an unlinked member and preserves the local ID. Later sign-ins use the WorkOS user ID. Old password hashes, passkeys and session records are ignored. Back up existing data before upgrading. Existing local credentials do not transfer to WorkOS.

## Connect Supabase

1. Create a Supabase project for this environment. Run the [initial migration](supabase/migrations/20260601000000_akiba.sql), the [wallet and vault migration](supabase/migrations/20260602000000_vault.sql) the [events migration](supabase/migrations/20260603000000_events.sql), the [category migration](supabase/migrations/20261223113827_categories.sql) the [listing store migration](supabase/migrations/20261223114444_listing_store.sql) and the [vendor promotions migration](supabase/migrations/20261224182000_vendor_promotions.sql) in that order in its SQL Editor. Skip migrations already applied. This creates a private `akiba` schema. Keep it out of the Data API's exposed schemas. The app uses PostgreSQL directly and WorkOS handles identity.
2. In Vercel, connect the Supabase resource to the matching AKIBA environment. The integration sets `POSTGRES_URL`, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Keep previews and tests off the live database. If connecting manually, copy **Connect → Transaction pooler** (port 6543), replace the password placeholder with the URL-encoded password and set `SUPABASE_DB_URL` on the server.
3. For a local connection check, set the same public variables and a private URI in an untracked `.env.local` and run `npm run check:supabase`. It checks the public API key, TLS connection, schema privacy and read access without returning customer records. Redeploy after changing Vercel variables. Verify sign-in and a draft product in a test environment.

AKIBA checks `SUPABASE_DB_URL`, then `DATABASE_URL`, then `POSTGRES_URL`. Remove stale overrides when using the Vercel integration. The role needs schema usage and table read/write privileges. TLS verification stays enabled. Local runs with no database URL use SQLite. Vercel requires PostgreSQL for sign-in and commerce. Setting the two public variables alone does not enable database access or copy existing data.

The server trusts the Supabase Root 2021 CA for shared pooler and direct Supabase database hosts. Certificate and hostname checks stay enabled. When Supabase rotates its root, update the PEM in `lib/supabase-ca.mjs` from the official Supabase CLI and verify its SHA-256 fingerprint in `tests/supabase.mjs`. For a project-specific CA, use the PEM from Database Settings → SSL Configuration as `SUPABASE_CA_CERT`. Redeploy after changing server variables.

For public Supabase API calls, import `createClient` from `utils/supabase/client.mjs` in the browser or `utils/supabase/server.mjs` in a Pages Router API route or `getServerSideProps`. These helpers do not store sessions. WorkOS handles sign-in and refresh. Keep member, wallet, product and ticket operations on the server through `lib/db.js`. Never place a PostgreSQL URI or secret key in a public variable.

## Production checks

```sh
npm run build
npm test
npm start
```

The tests start a separate production server and temporary SQLite database. They exercise route behavior, seller and buyer accounts, cart pricing, delivery, guest purchases, team invitations, read APIs, membership events, signed Stripe test webhooks and refunds. A test-only HTTP fixture simulates WorkOS responses and signs temporary access tokens. The tests also exercise UGX installments, simulated payouts, statement import, disputed orders and a separate mocked gateway callback. The tests use the official SDK without contacting live WorkOS, payment or mail services.

## Deploy to Vercel

Use the main branch, Next.js preset, Node.js 24, repository root (`./`) and default build settings. Use a different database and separate test credentials for each environment. Store credentials only in environment settings.

Set variables under **Settings → Environment Variables** for the deployment you are testing. The main domain uses **Production**. After saving changes, create a new deployment. Existing deployments retain their previous settings. Visit `/login` to identify missing settings or a short cookie password. The error page and function logs omit values.

Set `APP_URL` to the exact site origin (for example, `https://shop.example.com`). Use the same domain in your browser and the WorkOS redirect URI. A bare domain is treated as HTTPS. With an empty `APP_URL`, production uses `VERCEL_PROJECT_PRODUCTION_URL` when available, falling back to `VERCEL_URL`. Previews use `VERCEL_URL`. Enable Vercel system environment variables for automatic detection.

| Variable | Purpose |
| --- | --- |
| POSTGRES_URL | Server-only pooled PostgreSQL connection from the Supabase integration. |
| SUPABASE_DB_URL / DATABASE_URL | Optional server-only overrides, in priority order. |
| NEXT_PUBLIC_SUPABASE_URL | HTTPS project URL for public API calls. |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Publishable key for the same project. |
| SUPABASE_CA_CERT | Optional PEM trust override for database TLS. Leave blank to use the built-in Supabase production root plus Node’s default roots on Supabase hosts. |
| APP_URL | Canonical HTTPS origin without a trailing slash for AuthKit, invitation links and Stripe redirects. |
| WORKOS_CLIENT_ID, WORKOS_API_KEY | AuthKit environment credentials. |
| WORKOS_COOKIE_PASSWORD | Server-only random secret of at least 32 characters for sealing sessions. |
| STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET | Configure both for paid checkout. Enable Stripe Connect Express and the customer portal in Stripe test mode first. |
| STRIPE_TAX | Set to 1 only after configuring Stripe Tax. Automatic calculation does not register the operator or remit taxes. |
| RESEND_API_KEY, MAIL_FROM | Requires APP_URL and a verified sender for ticket receipts and opt-in creator broadcasts. |
| SELL_3D_ENABLED | Set to false to hide the 3D page. |

Configure Stripe to send the following account events to `/api/stripe`.

- `checkout.session.completed` and `checkout.session.async_payment_succeeded`
- `charge.refunded`
- `invoice.paid` and `customer.subscription.deleted`

Sellers start onboarding under Settings → Payout method. A connected account must have charges and payouts enabled. Stripe handles transfers through destination charges. The platform fee model uses 10% + 50¢ on direct checkout and 30% for items attributed to Discover. The app does not perform tax remittance. Validate attribution, account capabilities, liability, fee allocation, rounding, tax settings, renewal events, refunds and actual deposit amounts with the processor before any live use. The ledger shows estimates rather than bank balances.

## USD store scope and operational limits

- One seller per cart, USD, one-time orders or a separate monthly membership. Each product has one protected file and one shared text body. Versions are labels. There is no media transcoding, version-specific inventory or multi-file delivery.
- Team and collaborator links grant catalog viewing or product editing to the invited account after acceptance. Share invitations privately. USD affiliates have referral tracking only. Reports of piracy are saved locally.
- Broadcasts and post-purchase workflows deliver to the library. When configured, creators can queue opt-in emails and send them manually in batches of ten. There is no full campaign scheduler.
- The signed-in, read-only API subset covers `/api/v2/user`, `categories`, `products`, `sales`, `sales/summary` and `help/articles` including individual products, sales and articles. It uses the site's session. The public MCP endpoint at `/api/mcp` supports Help Center queries and published product discovery over HTTP. The original OAuth service and authenticated seller MCP tools remain unavailable.
- The AKIBA help center and MCP tools use the guides in `lib/guides.js`. Old help and blog paths open AKIBA resources. The versioned help API retains the original reference archive for compatibility.
- Review the public privacy, terms and data processing summaries before a public launch. They are general information and do not establish a signed data processing agreement.

## Attribution

The original taxonomy, legacy assets, reference templates and archive come from Gumroad commit `8fe7553f3`. See [LICENSE.md](LICENSE.md) and [TRADEMARK_GUIDELINES.md](TRADEMARK_GUIDELINES.md). The marketplace illustration and sample covers were generated for AKIBA. The demo audio is an original synthesized loop.
