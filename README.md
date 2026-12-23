# AKIBA

AKIBA is a standalone Next.js 16 marketplace for African creators. Home, Explore, Events, Vault, Saved and the creator tools share the same responsive interface. The design uses OpenUI React components, Lucide icons and locally bundled DM Sans.

## Checkout and seller earnings

Apply [the marketplace migration](supabase/migrations/20261223121843_market_layers.sql) after the listing store migration. All eight tables belong to the private AKIBA schema. Continue using WorkOS for sign-in. Keep gateway secrets and the AI key on the server.

1. Use an isolated sandbox database and set the HTTPS `APP_URL`. Register a **GET** IPN at `/api/pesapal/ipn` and put its UUID in `PESAPAL_IPN_ID`. Set `PESAPAL_CONSUMER_KEY` and `PESAPAL_CONSUMER_SECRET`. The hosted payment page offers the methods enabled on the merchant account. Confirm MTN MoMo, Airtel Money, card and currency support with Pesapal for each launch market. The return path is `/api/pesapal/return`.
2. The [native notification](https://developer.pesapal.com/api/) and browser return trigger authenticated transaction lookups. Neither supplies proof of payment. A separate relay can POST raw JSON with `OrderTrackingId` and `OrderMerchantReference` to `/api/pesapal/webhook`. Send the hexadecimal HMAC-SHA256 of the exact body in `X-Akiba-Signature` using `PESAPAL_WEBHOOK_SECRET`. This endpoint rejects missing or mismatched signatures. All paths match the stored tracking ID, reference, amount and currency. Repeated delivery reuses the order ID.
3. Set `NEXT_PUBLIC_UGX_PER_USD` to an approved whole-number conversion rate and rebuild. Without a rate the interface estimates at UGX 3,700 per dollar and live UGX payments are blocked. The order saves its rate. The buyer pays the listing currency. One discount applies per purchase. AKIBA20 gives 20% off and SUMMIT50 gives 50% off. The fee on the discounted amount is 10% for direct links and tickets or 20% for marketplace sales. Eligible promoters receive half the marketplace fee.
4. Test paid, failed, late and reversed orders, duplicate callbacks, provider limits and beneficiary checks with the merchant sandbox. Use separate live credentials, a live IPN and `PESAPAL_LIVE=1` only after validation. Keep sandbox credentials away from the production database. Recurring subscriptions still use Stripe Connect. Existing Stripe destination charges settle outside the AKIBA earnings balance.
5. At `/earnings` sellers submit the reference to their external identity review. A different WorkOS account listed in `AKIBA_REVIEWERS` checks the original records and separately confirms KACITA membership. Never put ID documents or banking secrets in the reference field. Health listings get a server-added educational disclaimer. Sellers can also flag less obvious health material.
6. The balance is computed in USD cents from unique receipts, UGX transfers, disputes, reversals and reserved withdrawals. Earnings move from pending to available after seven days. Tickets must also have reached the event end. A request reserves at least $10 for MoMo or $50 for bank. Reviewers check the destination, click **Approve** and confirm. Approval authorizes manual settlement. Send funds once through the contracted provider using the request ID for reconciliation. Record the unique external settlement reference after confirmation. Check the provider before retrying any uncertain result. Pesapal refunds currently require merchant review and manual processing. Check reversals and affected licences against the merchant report.

## Course builder and certificates

Open `/products/new` and expand **AI Starter Builder**. Set `OPENAI_API_KEY` to enable model drafting. The optional `AKIBA_BUILDER_MODEL` defaults to `gpt-4.1-mini`. The prompt is sent on request. The model has a 21-second deadline and the client switches to a labelled local draft after 24 seconds. Templates also cover missing credentials, invalid copy length or rate limits. Review the content before publishing.

Choose a title to fill an unpublished draft with ten lessons and suggested prices. Add a protected HTTPS resource and three quiz options to each lesson. Links are visible to paid learners, so restrict source hosting appropriately. Playback loads only the chosen format. Data saver prioritizes PDF and audio. The server grades the ten questions and issues a certificate at seven correct answers. The public verification page shows the learner's chosen name, course, score and date. PDF QR codes use `https://akiba.agents256.com/verify/<code>`. Only after acquiring and routing `akiba.app` to the AKIBA deployment with HTTPS, set `AKIBA_CERTIFICATE_ORIGIN=https://akiba.app` to switch new PDF downloads. Keep the original domain working for existing certificates.

## Event ticketing

Open [Events](/events) to browse or publish an event. Signed-in buyers can reserve free tickets, pay in UGX by Mobile Money and download individual QR passes from [My tickets](/events/tickets). [Manage events](/events/manage) covers sales, door staff, online admission, cancellation and refund tracking.

Before deployment, apply [the events migration](supabase/migrations/20260603000000_events.sql) after the two existing migrations. Configure an authenticated one-minute worker for payment recovery. See [the ticketing operations guide](EVENTS.md) for setup, payout timing, testing and launch checks.

## Explore and start selling

[Browse all categories](/discover?categories=all) searches the original 365 category paths alongside six local stores and their subcategories. A parent includes its descendants. Use Filters to narrow by product type, language, seller verification, price and currency. A range uses UGX unless USD is selected. Price ordering groups results by currency. Language and verification apply to listings with that information.

Start selling takes new accounts through WorkOS to [Create](/create). For AKIBA production, register `https://akiba.agents256.com/api/auth/callback` and set `APP_URL=https://akiba.agents256.com`. If Vercel supplies the older `akibaug.vercel.app` production alias, sign-in starts on the custom domain before setting its cookie. Other deployments use their configured origin.

The optional listing assistant ranks categories using product details and optional reference notes on the device. Sellers can select up to three PDF, DOCX, TXT or Markdown files (5 MB per file). They can edit the extracted text before drafting. The assistant reads up to five pages per PDF and 6,000 characters in total. These references are separate from buyer downloads and are never submitted with the form. Check drafts for private information before applying them. When an English browser language model is already available, it can draft a description from the title, description, audience and included items. Other browsers assemble the supplied notes into editable text. No cloud key or model download is required. Sellers review and apply suggestions before saving. The assistant does not automatically read buyer files, paid content or wallet details.

## Category administration

After signing in with a verified WorkOS address in `AKIBA_REVIEWERS`, open [Manage categories](/admin/categories) from the account menu or [Marketplace review](/review). The existing reviewer role also manages wallets and disputes. Restrict this list to trusted administrators. Other accounts cannot open this page or change the catalog.

The [category migration](supabase/migrations/20261223113827_categories.sql) loads the 365 original paths, six local sections, 24 local subcategories and seven additional Education entries. The live source is `akiba.categories`. New installations should also apply the [listing store migration](supabase/migrations/20261223114444_listing_store.sql) so moving a listing preserves the original file delivery and licence rules. The server reads the current hierarchy on each page request. The archived taxonomy JSON is used for regression checks.

- Select **New category** for a root or choose a parent. Open an existing category to change its display name, description, order, visibility, icon or banner. Names can change without breaking the saved path. Lower order numbers appear first.
- **Feature on homepage** adds the category to Home and Explore shortcuts. Deactivating a parent hides its branch from discovery, new listings and category suggestions. Reactivating it preserves each child's own visibility. Direct product links and previous purchases are unaffected.
- Use **Move a product** to reassign an existing draft or published product. The count on each branch includes descendants. Only empty, unlinked categories can be deleted. The six delivery stores are protected.
- Icons and banners accept PNG, JPEG or WebP up to 500 KB and 16 megapixels. The server converts them to WebP before saving them in the private database.

## Marketplace previews

With an empty catalog, the marketplace shows six illustrative listings for Scholar, Shamba, Books, Beats, Shots and Build. Open [the house plan](/preview/nansana) to compare packages or [the drum kit](/preview/afro-fusion) to play a 16-second demo. Sample prices are in UGX. The preview dialog never initiates payment and sample bookmarks stay in the current browser.

Once a creator publishes, the catalog shows live products. UGX listings use Mobile Money. USD products keep Stripe checkout, carts and memberships. Live bookmarks are linked to the signed-in account. The creator dashboard aggregates daily sales less platform fees in UTC. Check Stripe for actual payouts.

## Uganda marketplace

AKIBA connects a creator's WhatsApp audience to paid files, a buyer vault and a Mobile Money wallet. Scholar and Build lead the Kampala rollout. All six categories are available. To limit new UGX listings, set `AKIBA_STORES=scholar,build`. Existing listings, purchases, and the USD catalog remain accessible.

### Try a sale locally

1. Configure WorkOS as described below. With database URLs unset, run `AKIBA_SIMULATOR=1 SQLITE_FILE=uganda-demo.sqlite npm run dev`. The simulator runs only on local SQLite and uses fictional transactions. Never place production data in this file.
2. Visit `/create`. Sign in, select MTN or Airtel, enter a fictional number, use the displayed test code and choose a handle. Publish a Scholar PDF in whole shillings or supply three Build packages. A public audio introduction can be up to 60 seconds and 2 MiB. Packaging, rights, construction approvals, consultations and fulfillment of non-file services are the seller's responsibility.
3. Open the share link in another browser with a different test number. Approve or decline the simulated request. Check `/vault` for access and `/wallet` for transfer status. Signed-in orders follow the WorkOS account. Guest orders depend on a 30-day browser cookie. Keep this browser and its cookies through both payments. Use a signed-in account for longer access.
4. Link another account's wallet to test WhatsApp referrals. A marketplace sale of UGX 15,000 allocates 12,000 to the seller and 3,000 to AKIBA. A valid referral pays 1,500 out of AKIBA's share. Integer rounding remainders go to AKIBA. Seller and buyer self-referrals are excluded by account and phone.
5. Basic plans have an online page viewer. Standard provides a PDF or ZIP. Premium provides a ZIP. When enabled, the Premium 30% installment unlocks the first Basic page and the remaining 70% unlocks the archive. Direct PDF deliveries are stamped on every page. ZIP contents and audio are delivered unchanged. The app does not verify archive contents or enforce professional licensing.
6. Use **Save offline** on an eligible download and set a passphrase. The web vault uses IndexedDB, PBKDF2 and AES-256-GCM, with a 30-day app expiry. The service worker only caches the public offline shell. Exported downloads are plaintext. Copies can survive online revocation. A browser cannot enforce Android screenshot blocking or hardware-backed DRM.

### Operations and deployment

- Apply all six migrations in order before deploying. Use separate databases for simulator, sandbox and live. The first Mobile Money write binds the database mode. Use the Vercel Node runtime. Files are split into 1 MiB requests and stored in the private schema as Base64. Upload limit is 100 MiB per asset. Generation and delivery currently assemble files in memory. Before scaling, test large files, render time, function memory, database capacity and mobile bandwidth on the actual hosting plan. Review scanning, retention of incomplete uploads and migration to private object storage.
- With no gateway token the Mobile Money path stays disabled. Set `PAWAPAY_TOKEN` for the pawaPay v2 sandbox. Validate both provider codes, prediction, limits, status fields, retries and customer prompts with the contracted provider. Wallet verification uses Africa's Talking (`AT_USERNAME`, `AT_API_KEY`) and can send real SMS even in gateway sandbox mode. Only use approved numbers. Never collect a PIN. WorkOS handles identity. The SMS code verifies the wallet phone.
- After merchant approval and end-to-end provider testing, use live credentials with `PAWAPAY_LIVE=1` on a clean production database. Approved withdrawals are settled manually. Validate local data protection, AML/KYC, tax, refunds, reversal procedures and escrow obligations with qualified reviewers before handling real funds. Provider fees come out of operating margin. Payout timing depends on the provider.
- Buyers poll for confirmation every two seconds. An optional trusted relay can POST raw JSON containing `depositId`, `refundId` or `payoutId` to `/api/v1/webhooks/momo` with a hex HMAC-SHA256 of the bytes in `x-callback-signature` using `MOMO_CALLBACK_SECRET`. The relay must authenticate the upstream callback. Direct gateway signature formats require adaptation. A callback only triggers a new authenticated provider status lookup. The ledger, transfers and license are committed together after a match.
- All UGX earnings have a seven-day hold. Set `AKIBA_REVIEWERS` to trusted verified WorkOS email addresses. Review registration numbers externally, then record decisions at `/review`. Reports from the vault pause unsubmitted transfers on that order. Upholding a case unpublishes the listing and revokes online access for that purchase. Review already submitted payouts, refunds and failed transfers with the provider manually. Revocation does not reverse settled payments.
- Set a strong `CRON_SECRET`. Vercel Cron requests `GET /api/v1/reconcile` at 22:00 UTC (01:00 Kampala). It checks 15 pending orders and up to 100 due transfers per call. Use a frequent authenticated scheduler for timely release, callback recovery and volume beyond these batches. Monitor the JSON response for unavailable providers, ledger imbalances and up to 100 unmatched entries. Compare with cumulative **settled** provider transactions by posting the following normalized body to the same route, in batches of up to 500 entries. Both methods require `Authorization: Bearer <CRON_SECRET>`. Replace the placeholder reference with the provider deposit, refund or payout UUID. Import statements using a trusted process. No external statements are fetched automatically.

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

After configuring WorkOS below, create a seller account, create a product and save it as a draft. Open the editor to attach a file up to 2 MiB, add any versions on separate lines and publish it. Visit the product from another browser, add it to the cart and check out. Guest purchases stay in the browser for 30 days. Sign up or log in with the same email on that device to claim them. Memberships require an account.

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

1. Create a Supabase project for this environment. Run the [initial migration](supabase/migrations/20260601000000_akiba.sql), the [wallet and vault migration](supabase/migrations/20260602000000_vault.sql) the [events migration](supabase/migrations/20260603000000_events.sql), the [category migration](supabase/migrations/20261223113827_categories.sql) and the [listing store migration](supabase/migrations/20261223114444_listing_store.sql), followed by the [marketplace migration](supabase/migrations/20261223121843_market_layers.sql) in that order in its SQL Editor. Skip migrations already applied. This creates a private `akiba` schema. Keep it out of the Data API's exposed schemas. The app uses PostgreSQL directly and WorkOS handles identity.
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

Sellers start onboarding under Settings → Payout method. A connected account must have charges and payouts enabled. Stripe handles transfers through destination charges. The platform fee model uses 10% on direct checkout and 20% for items attributed to Discover. The app does not perform tax remittance. Validate attribution, account capabilities, liability, fee allocation, rounding, tax settings, renewal events, refunds and actual deposit amounts with the processor before any live use. The ledger shows estimates rather than bank balances.

## USD store scope and operational limits

- One seller per cart, USD, one-time orders or a separate monthly membership. Each product has one protected file and one shared text body. Versions are labels. There is no media transcoding, version-specific inventory or multi-file delivery.
- Team and collaborator links grant catalog viewing or product editing to the invited account after acceptance. Share invitations privately. USD affiliates have referral tracking only. Reports of piracy are saved locally.
- Broadcasts and post-purchase workflows deliver to the library. When configured, creators can queue opt-in emails and send them manually in batches of ten. There is no full campaign scheduler.
- The signed-in, read-only API subset covers `/api/v2/user`, `categories`, `products`, `sales`, `sales/summary` and `help/articles` including individual products, sales and articles. It uses the site's session. The public MCP endpoint at `/api/mcp` supports Help Center queries and published product discovery over HTTP. The original OAuth service and authenticated seller MCP tools remain unavailable.
- The AKIBA help center and MCP tools use the guides in `lib/guides.js`. Old help and blog paths open AKIBA resources. The versioned help API retains the original reference archive for compatibility.
- Review the public privacy, terms and data processing summaries before a public launch. They are general information and do not establish a signed data processing agreement.

## Attribution

The original taxonomy, legacy assets, reference templates and archive come from Gumroad commit `8fe7553f3`. See [LICENSE.md](LICENSE.md) and [TRADEMARK_GUIDELINES.md](TRADEMARK_GUIDELINES.md). The marketplace illustration and sample covers were generated for AKIBA. The demo audio is an original synthesized loop.
