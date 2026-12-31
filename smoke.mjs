import { pdfDisposition } from "./lib/download.mjs";
import {
  approveVendor,
  application,
  decision,
  vendor,
} from "./tests/registration.mjs";
import { productFile } from "./lib/product-file.mjs";
import { kacyberTest } from "./tests/kacyber.mjs";
import { scholarTests } from "./tests/scholar.mjs";
import { eventTests, gatewayEventTests } from "./tests/events.mjs";
import Stripe from "stripe";
import { get as httpGet } from "node:http";
import sharp from "sharp";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { appOrigin, authOrigin, shareOrigin } from "./lib/app-origin.mjs";

const vercel = {
  VERCEL: "1",
  VERCEL_ENV: "production",
  VERCEL_PROJECT_PRODUCTION_URL: "shop.vercel.app",
  VERCEL_URL: "shop-preview.vercel.app",
};

test("WorkOS uses the registered AKIBA domain only for the production alias", () => {
  const env = { ...vercel, APP_URL: "https://akibaug.vercel.app" };
  assert.equal(authOrigin(env), "https://akiba.agents256.com");
  assert.equal(authOrigin({ ...env, VERCEL_ENV: "preview" }), env.APP_URL);
  assert.equal(
    authOrigin({ ...env, APP_URL: "https://shop.example.org" }),
    "https://shop.example.org",
  );
  assert.equal(
    authOrigin({
      ...vercel,
      VERCEL_PROJECT_PRODUCTION_URL: "akibaug.vercel.app",
    }),
    "https://akiba.agents256.com",
  );
});

test("Production and preview use their respective Vercel domains", () => {
  assert.equal(appOrigin(vercel), "https://shop.vercel.app");
  assert.equal(
    appOrigin({ ...vercel, VERCEL_ENV: "preview" }),
    "https://shop-preview.vercel.app",
  );
  assert.equal(
    appOrigin({ ...vercel, APP_URL: " shop.example.com/ " }),
    "https://shop.example.com",
  );
  assert.equal(
    appOrigin({ ...vercel, APP_URL: "https://shop.example.com/" }),
    "https://shop.example.com",
  );
  assert.equal(appOrigin({}), "http://localhost:3000");
  for (const APP_URL of [
    "http://shop.example.com",
    "http://localhost:3000",
    "https://shop.example.com/login",
    "https://owner@shop.example.com",
  ])
    assert.equal(appOrigin({ ...vercel, APP_URL }), null);
});

test("Only the AKIBA public domain can override the configured share origin", () => {
  const env = { ...vercel, APP_URL: "https://akibaug.vercel.app" };
  const domain = "akiba.agents256.com";
  assert.equal(shareOrigin({ host: domain }, env), "https://" + domain);
  assert.equal(
    shareOrigin({ "x-forwarded-host": domain + ":443" }, env),
    "https://" + domain,
  );
  assert.equal(
    shareOrigin(
      { host: domain + ".invalid", "x-forwarded-host": "evil.example" },
      env,
    ),
    env.APP_URL,
  );
  assert.equal(appOrigin(env), env.APP_URL);
});

test("Vercel sign-in reports only invalid settings and never outputs values", async (t) => {
  const port = 14500 + Math.floor(Math.random() * 5000);
  const base = "http://127.0.0.1:" + port;
  const key = randomUUID(),
    password = randomUUID().slice(0, 20);
  const server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      env: {
        ...process.env,
        ...vercel,
        APP_URL: "",
        WORKOS_CLIENT_ID: "",
        WORKOS_COOKIE_PASSWORD: password,
        WORKOS_API_KEY: key,
        SUPABASE_DB_URL: "",
        DATABASE_URL: "",
        POSTGRES_URL: "",
      },
    },
  );
  let logs = "";
  server.stderr.on("data", (chunk) => {
    logs += chunk;
  });
  t.after(() => server.kill());
  let response;
  for (let i = 0; i < 80; i++) {
    try {
      response = await fetch(base + "/login", { redirect: "manual" });
      break;
    } catch {
      await delay(125);
    }
  }
  assert.equal(response?.status, 503);
  const body = await response.text();
  assert.match(body, /WORKOS_CLIENT_ID is missing/);
  assert.match(body, /WORKOS_COOKIE_PASSWORD must be at least 32/);
  assert.match(body, /SUPABASE_DB_URL is missing/);
  assert.doesNotMatch(body, /APP_URL|WORKOS_API_KEY/);
  for (const path of [
    "/",
    "/events",
    "/discover",
    "/vault",
    "/saved",
    "/cart_items_count",
    "/checkout",
  ]) {
    const response = await fetch(base + path, {
      headers: { cookie: "session=expired; cart=expired" },
    });
    assert.equal(response.status, 200, path);
    if (path === "/checkout")
      assert.match(await response.text(), /temporarily unavailable/);
  }
  for (const secret of [key, password])
    assert.ok(!(body + logs).includes(secret));
});

test("Book downloads use a short safe title with one PDF extension", () => {
  const header = pdfDisposition('  Café / "Book"：\r\n Part 1.PDF ');
  assert.equal(
    header,
    `attachment; filename="Cafe Book Part 1.pdf"; filename*=UTF-8''Caf%C3%A9%20Book%20Part%201.pdf`,
  );
  assert.match(pdfDisposition("../"), /filename="Book\.pdf"/);
  assert.match(pdfDisposition("x".repeat(160)), /filename="x{60}\.pdf"/);
});

const noKaCyber = {
  KACYBER_APP_ID: "",
  KACYBER_API_KEY: "",
  KACYBER_CALLBACK_SECRET: "",
  KACYBER_ENV: "",
};
async function storefront(
  t,
  simulator = true,
  hosted = false,
  ownerEmail = "",
) {
  const dir = mkdtempSync(join(tmpdir(), "akiba-"));
  const port = 3500 + Math.floor(Math.random() * 10000);
  const base = "http://127.0.0.1:" + port;
  const secret = randomUUID();
  const legacy = { id: randomUUID(), email: "legacy@example.org" };
  const initial = new DatabaseSync(join(dir, "test.sqlite"));
  initial.exec(
    "CREATE TABLE members(id text primary key,email text unique,hash text)",
  );
  initial
    .prepare("INSERT INTO members VALUES(?,?,?)")
    .run(legacy.id, legacy.email, "obsolete");
  initial.close();
  const server = spawn(
    process.execPath,
    [
      "--require",
      "./tests/workos-fixture.cjs",
      "--import",
      "./tests/premium-fixture.mjs",
      ...(hosted ? ["--require", "./tests/kacyber-fixture.cjs"] : []),
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        VERCEL: "",
        RESEND_API_KEY: "",
        DATABASE_URL: "",
        POSTGRES_URL: "",
        SUPABASE_DB_URL: "",
        WORKOS_API_KEY: "sk_test_" + randomUUID(),
        WORKOS_CLIENT_ID: "client_fixture",
        WORKOS_COOKIE_PASSWORD: randomUUID(),
        APP_URL: base,
        STRIPE_SECRET_KEY: secret,
        STRIPE_WEBHOOK_SECRET: secret,
        SQLITE_FILE: join(dir, "test.sqlite"),
        DEMO_CHECKOUT: "1",
        AKIBA_SIMULATOR: simulator ? "1" : "0",
        PAWAPAY_TOKEN: "",
        ...noKaCyber,
        ...(hosted
          ? {
              APP_URL: "https://akiba.example.org",
              VERCEL_ENV: "",
              KACYBER_APP_ID: "test-app",
              KACYBER_API_KEY: "test-only-credential",
              KACYBER_CALLBACK_SECRET: secret,
              KACYBER_ENV: hosted === "sandbox" ? "sandbox" : "live",
              KACYBER_DIRECT_METHODS: hosted === "online" ? "" : "momo,card",
              AKIBA_PREMIUM_ENABLED: "1",
            }
          : {}),
        CRON_SECRET: secret,
        AKIBA_SUPERADMIN_EMAIL: ownerEmail,
        AKIBA_REVIEWERS: "review@example.org",
      },
    },
  );
  t.after(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 80; i++) {
    try {
      if ((await fetch(base)).ok) break;
    } catch {}
    await delay(125);
  }
  async function get(path, cookie = "") {
    const r = await fetch(base + path, {
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(r.status, 200, path);
    return r.text();
  }
  async function post(action, data, cookie = "", status = 303) {
    const r = await fetch(base + "/api/" + action, {
      method: "POST",
      body: new URLSearchParams(data),
      headers: { cookie },
      redirect: "manual",
    });
    assert.equal(r.status, status, action);
    return r.headers.get("set-cookie")?.split(";")[0];
  }
  async function begin(flow, { email, next = "", product }) {
    const query = new URLSearchParams({ next });
    if (product) query.set("product", product);
    const res = await fetch(
      base +
        (flow === "google"
          ? "/api/auth/google"
          : flow === "signup"
            ? "/signup"
            : "/login") +
        "?" +
        query,
      {
        redirect: "manual",
      },
    );
    assert.equal(res.status, 303, await res.text());
    const url = new URL(res.headers.get("location"));
    assert.equal(url.origin, "https://api.workos.com");
    const params = url.searchParams;
    assert.equal(
      params.get("provider"),
      flow === "google" ? "GoogleOAuth" : "authkit",
    );
    assert.equal(
      params.get("screen_hint"),
      flow === "google" ? null : flow === "signup" ? "sign-up" : "sign-in",
    );
    assert.equal(
      params.get("redirect_uri"),
      (hosted ? "https://akiba.example.org" : base) + "/api/auth/callback",
    );
    assert.equal(params.get("code_challenge_method"), "S256");
    const code = Buffer.from(
      JSON.stringify({ email, challenge: params.get("code_challenge") }),
    ).toString("base64url");
    const state = params.get("state");
    const cookie = res.headers.get("set-cookie").split(";")[0];
    return (extra = "", value = state) =>
      fetch(
        base +
          "/api/auth/callback?" +
          new URLSearchParams({ code, state: value }),
        {
          headers: { cookie: [cookie, extra].filter(Boolean).join("; ") },
          redirect: "manual",
        },
      );
  }
  async function signIn(flow, account, extra = "") {
    const callback = await begin(flow, account);
    const res = await callback(extra);
    assert.equal(res.status, 303, await res.text());
    assert.equal(
      res.headers.get("location"),
      ["/checkout", "/library"].includes(account.next)
        ? account.next
        : "/account",
    );
    const cookie = res.headers
      .getSetCookie()
      .find((c) => c.startsWith("session="));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/i);
    return cookie.split(";")[0];
  }
  const account = () => ({ email: randomUUID() + "@example.org" });
  return { dir, base, legacy, secret, get, post, begin, signIn, account };
}

test("KaCyberPay hosted product, ticket and Premium payments", async (t) =>
  kacyberTest(t, await storefront(t, false, true)));

test("Online product checkout offers hosted Mobile Money and debit cards without a wallet", async (t) =>
  kacyberTest(t, await storefront(t, false, "online"), false, true));

test("KaCyberPay sandbox receipts never issue access or earnings", async (t) =>
  kacyberTest(t, await storefront(t, false, "sandbox"), true));

test("Public pages, seller, private delivery and buyer", async (t) => {
  const { dir, base, legacy, secret, get, post, begin, signIn, account } =
    await storefront(t);
  for (const page of [
    "/",
    "/about",
    "/pricing",
    "/features",
    "/privacy",
    "/terms",
    "/dpa",
    "/prohibited",
    "/saas",
    "/small-bets",
    "/hackathon",
    "/sell/3d",
  ])
    assert.match(await get(page), /Start selling/);
  const shareImage = base + "/akiba-v2.jpg";
  function checkShare(html, url, image = shareImage) {
    const head = html.split("</head>")[0];
    for (const property of ["title", "description", "image", "url"]) {
      assert.equal(
        head.split('property="og:' + property + '"').length,
        2,
        property,
      );
    }
    assert.ok(head.includes('property="og:image" content="' + image + '"'));
    assert.ok(head.includes('property="og:url" content="' + url + '"'));
    const wide =
      image === shareImage ? base + "/images/akiba-share.jpg" : image;
    assert.ok(head.includes('name="twitter:image" content="' + wide + '"'));
    return head;
  }
  await t.test(
    "WhatsApp previews and browser icons work without a session or JavaScript",
    async () => {
      const options = {
        headers: { "User-Agent": "WhatsApp/2.24.7.81 A" },
        redirect: "manual",
      };
      for (const path of ["/", "/discover", "/preview/nansana", "/about"]) {
        const response = await fetch(base + path, options);
        assert.equal(response.status, 200);
        const head = checkShare(await response.text(), base + path);
        assert.match(head, /property="og:image:width" content="640"/);
        assert.match(head, /property="og:image:height" content="640"/);
        for (const file of [
          "favicon.svg",
          "favicon.ico",
          "favicon-32x32.png",
          "apple-touch-icon.png",
        ]) {
          assert.ok(head.includes('href="/' + file + '"'));
        }
      }
      for (const path of [
        "/favicon.svg",
        "/favicon.ico",
        "/favicon-32x32.png",
        "/apple-touch-icon.png",
      ]) {
        const r = await fetch(base + path, options);
        assert.equal(r.status, 200);
        assert.match(r.headers.get("content-type"), /^image\//);
      }
      const card = await fetch(shareImage, options);
      assert.equal(card.status, 200);
      assert.equal(card.headers.get("content-type"), "image/jpeg");
      const bytes = Buffer.from(await card.arrayBuffer());
      const { width, height, isProgressive } = await sharp(bytes).metadata();
      assert.deepEqual([width, height, isProgressive], [640, 640, false]);
      assert.ok(bytes.length < 50000);
      // Use the public custom domain for HTTP Host while APP_URL points elsewhere.
      const customGet = (path) =>
        new Promise((resolve, reject) => {
          httpGet(
            base + path,
            { headers: { ...options.headers, Host: "akiba.agents256.com" } },
            (res) => {
              const chunks = [];
              res.on("data", (chunk) => chunks.push(chunk));
              res.on("end", () =>
                resolve({ status: res.statusCode, buf: Buffer.concat(chunks) }),
              );
              res.on("error", reject);
            },
          ).on("error", reject);
        });
      for (const path of ["/", "/?share=2", "/about", "/preview/nansana"]) {
        const { status, buf } = await customGet(path);
        assert.equal(status, 200);
        const head = buf.toString().split("</head>")[0];
        const imageUrl = "https://akiba.agents256.com/akiba-v2.jpg";
        assert.ok(
          head
            .slice(0, 1024)
            .includes('property="og:image" content="' + imageUrl + '"'),
        );
        assert.ok(
          head.includes(
            'property="og:image:secure_url" content="' + imageUrl + '"',
          ),
        );
        assert.ok(
          head.includes(
            'property="og:url" content="https://akiba.agents256.com/',
          ),
        );
        assert.ok(!head.includes(base));
      }
      const liveImage = await customGet("/akiba-v2.jpg");
      assert.equal(liveImage.status, 200);
      assert.ok(liveImage.buf.equals(bytes));
    },
  );
  await t.test(
    "Homepage guides open distinct public articles and footer links stay available",
    async () => {
      const home = await get("/");
      const section = home.match(
        /<section[^>]+aria-labelledby="creator-guides"[^>]*>([\s\S]*?)<\/section>/,
      )[1];
      const links = [...section.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(links[0], "/help");
      assert.equal(links.length, 4);
      assert.equal(new Set(links).size, 4);
      for (const path of links.slice(1)) {
        assert.match(path, /^\/help\/article\//);
        assert.match(await get(path), /<article>/);
      }
      const footer = home.match(/<footer[^>]*>([\s\S]*?)<\/footer>/)[1];
      for (const path of [
        "/about",
        "/pricing",
        "/help",
        "/privacy",
        "/terms",
      ]) {
        assert.ok(footer.includes('href="' + path + '"'));
        await get(path);
      }
      assert.match(footer, /href="#top"/);
      assert.match(home, /<header id="top"/);
    },
  );

  const props = (html) =>
    JSON.parse(
      html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s)[1],
    ).props.pageProps;
  await t.test(
    "Marketplace shortcuts, help topics and empty cart lead to working destinations",
    async () => {
      const home = await get("/");
      const highlights = home.match(
        /<nav aria-label="More on AKIBA"[^>]*>([\s\S]*?)<\/nav>/,
      )[1];
      for (const path of ["/events", "/earn"]) {
        assert.ok(highlights.includes('href="' + path + '"'));
        await get(path);
      }
      assert.match(home, /images\/collections\/books.webp/);
      const help = await get("/help");
      const links = [...help.matchAll(/href="\/help\/article\/([^"]+)"/g)].map(
        (m) => m[1],
      );
      assert.deepEqual(
        links.sort(),
        props(help)
          .items.map((g) => g.slug)
          .sort(),
      );
      assert.equal(links.length, new Set(links).size);
      const filtered = await get("/help?q=check%20in%20guests");
      assert.match(
        filtered,
        /href="\/help\/article\/3002-sell-tickets-and-check-in-guests"/,
      );
      assert.doesNotMatch(filtered, /href="\/help\/article\/13-getting-paid"/);
      assert.match(await get("/help?q=zzzzzzmissing"), /Clear search/);
      assert.match(
        await get("/checkout"),
        /Your cart is empty[\s\S]*href="\/discover"/,
      );
    },
  );
  await t.test(
    "AKIBA samples, category filters and product previews",
    async () => {
      const home = await get("/");
      assert.match(home, /Featured picks/);
      assert.doesNotMatch(home, /gumroad/i);
      for (const name of [
        "Scholar",
        "Shamba",
        "Books",
        "Beats",
        "Shots",
        "Build",
      ]) {
        assert.match(home, new RegExp(name));
        assert.match(
          await get("/discover?category=" + name.toLowerCase()),
          /class="ak-card"/,
        );
      }
      const books = await get(
        "/discover?category=books&currency=UGX&sort=highest",
      );
      assert.match(books, /<h1[^>]*>Books<\/h1>/);
      assert.match(books, /aria-label="Marketplace categories"/);
      assert.match(books, /Browse by genre/);
      assert.match(books, /aria-controls="topics"/);
      assert.match(books, /<dialog[^>]+aria-labelledby="filter-title"/);
      assert.match(
        books,
        /currency=UGX&amp;sort=highest&amp;category=books%2Fshort-stories/,
      );
      assert.match(books, /href="\/discover" aria-current="page"/);
      assert.match(await get("/discover?query=Kintu"), /Nansana/);
      assert.match(await get("/discover?category=scholar"), /Study Guides/);
      assert.match(
        await get(
          "/discover?category=scholar%2Fstudy-guides&kind=ebook&currency=UGX",
        ),
        /class="ak-card"/,
      );
      assert.doesNotMatch(
        await get("/discover?category=scholar&currency=USD"),
        /class="ak-card"/,
      );
      const sorted = await get("/discover?sort=highest&currency=UGX");
      assert.ok(sorted.indexOf("Nansana") < sorted.indexOf("Drum Kit"));
      assert.match(await get("/preview/nansana"), /UGX 250,000/);
      assert.match(await get("/preview/afro-fusion"), /afro-fusion.mp3/);
      assert.equal((await fetch(base + "/preview/unknown")).status, 404);
      assert.doesNotMatch(await get("/preview/nansana"), /action="\/api\/add"/);
      assert.match(await get("/help/article/13-getting-paid"), /Stripe/);
      assert.match(await get("/checkout"), /cart is empty/);
    },
  );
  await t.test(
    "WorkOS callback checks verification, PKCE, state and replay",
    async () => {
      const callback = await begin("login", account());
      assert.equal((await callback("", "invalid")).status, 400);
      assert.equal((await callback()).status, 303);
      assert.equal((await callback()).status, 400);
      const unverified = await begin("signup", {
        email: "unverified@example.org",
      });
      assert.equal((await unverified()).status, 403);
      const refreshed = await signIn("login", {
        email: "refresh@example.org",
        next: "https://example.org",
      });
      await get("/account", refreshed);
      for (const action of [
        "signup",
        "login",
        "passkey",
        "password",
        "reset",
        "recover",
      ])
        await post(action, {}, "", 410);
    },
  );
  await t.test(
    "One verified registration opens buying and the private seller dashboard",
    async () => {
      assert.match(await get("/"), /href="\/sell"/);
      assert.match(
        await get("/sell"),
        /href="\/signup\?next=\/dashboard">Create account/,
      );
      const callback = await begin("signup", {
        ...account(),
        next: "/dashboard",
      });
      const response = await callback();
      assert.equal(response.status, 303);
      assert.ok(
        !response.headers
          .getSetCookie()
          .some((c) => /^registration=[^;]/.test(c)),
      );
      assert.equal(response.headers.get("location"), "/dashboard");
      const cookie = response.headers
        .getSetCookie()
        .find((c) => c.startsWith("session="))
        .split(";")[0];
      const accountPage = await get("/account", cookie);
      assert.match(accountPage, /Start selling/);
      assert.match(accountPage, /My purchases/);
      assert.match(await get("/dashboard", cookie), /Recent drafts/);
      assert.match(await get("/create", cookie), /Save draft/);
      assert.doesNotMatch(await get("/events/new", cookie), /Publish event/);
      assert.equal(
        (await fetch(base + "/admin/vendors", { headers: { cookie } })).status,
        404,
      );
      await approveVendor(base, signIn, cookie);
      const dashboard = await get("/dashboard", cookie);
      for (const label of [
        "Vendor dashboard",
        "My products",
        "My events",
        "Premium promotions",
        "Vendor support",
      ])
        assert.ok(dashboard.includes(label), label);
      for (const path of ["/create", "/products/new"]) {
        const edit = await get(path, cookie);
        assert.match(edit, /Listing assistant/);
        assert.match(edit, /name="file0"/);
        assert.match(edit, /name="coverFile"/);
        assert.match(edit, /Publish product/);
        assert.doesNotMatch(edit, /Save a draft first to attach/);
        assert.match(edit, /value="3d"/);
        assert.match(edit, /href="\/events\/new"/);
        assert.match(edit, /aria-pressed="true"[^>]*>UGX<\/button>/);
        assert.match(edit, /aria-pressed="false"[^>]*>USD<\/button>/);
        assert.match(
          edit,
          /step="1"[^>]*name="price"|name="price"[^>]*step="1"/,
        );
      }
    },
  );

  async function checkReturn(path, credentials) {
    const redirect = await fetch(base + path, { redirect: "manual" });
    assert.equal(redirect.status, 307, path);
    const login = new URL(redirect.headers.get("location"), base);
    assert.equal(login.pathname, "/login");
    assert.equal(login.searchParams.get("next"), path);
    const resume = await begin("login", { ...credentials, next: path });
    assert.equal((await resume()).headers.get("location"), path);
  }
  await t.test(
    "Sign-in keeps the requested creator or library page",
    async () => {
      const credentials = account();
      await signIn("signup", credentials);
      for (const path of [
        "/premium",
        "/scholar/new?category=books%2Ffiction",
        "/scholar/new?category=3d%2F3d-assets%2Faccessories%2Fbags",
        "/products/new",
        "/products",
        "/library",
        "/library?archived=1",
        "/library/purchase/" + randomUUID(),
        "/products/" + randomUUID() + "/edit",
        "/settings/team",
        "/dashboard",
        "/support",
        "/support?view=vendor",
        "/dashboard/sales",
        "/create",
        "/wallet",
      ])
        await checkReturn(path, credentials);
      for (const next of [
        "//example.org",
        "/settings/team?invite=bad&url=evil",
        "/products/../login",
      ]) {
        const resume = await begin("login", { ...credentials, next });
        assert.equal((await resume()).headers.get("location"), "/account");
      }
    },
  );
  const seller = account();
  const first = await signIn("signup", seller);
  const logout = await fetch(base + "/api/logout", {
    method: "POST",
    headers: { cookie: first },
    redirect: "manual",
  });
  assert.equal(logout.status, 303);
  assert.equal(
    new URL(logout.headers.get("location")).pathname,
    "/user_management/sessions/logout",
  );
  const loggedOut = (cookie) =>
    fetch(base + "/dashboard", { headers: { cookie }, redirect: "manual" });
  assert.equal(
    (await loggedOut(first)).headers.get("location"),
    "/login?next=%2Fdashboard",
  );
  const owner = await signIn("login", seller);
  await approveVendor(base, signIn, owner);
  await t.test("Other device sessions can be revoked", async () => {
    const other = await signIn("login", seller);
    await post("revoke", {}, owner);
    assert.equal(
      (await loggedOut(other)).headers.get("location"),
      "/login?next=%2Fdashboard",
    );
    await get("/dashboard", owner);
  });
  const buyer = await signIn("signup", account());
  const product = {
    title: "Watercolour",
    cover: "https://example.org/cover.jpg",
    price: "12.50",
    description: "Portraits",
    category: "shots",
    body: "Private tutorial",
  };
  await t.test("A shilling price cannot reach dollar checkout", async () => {
    await post(
      "save",
      { ...product, currency: "UGX", price: "15000", published: "on" },
      owner,
      400,
    );
    await post("save", { ...product, currency: "EUR" }, owner, 400);
    await post(
      "save",
      { ...product, currency: "USD", price: "12.505" },
      owner,
      400,
    );
  });
  await post("save", { ...product, currency: "USD" }, owner);
  const id = (await get("/products", owner)).match(
    /products\/([a-f0-9-]{36})/,
  )[1];
  const editor = await get("/products/" + id + "/edit", owner);
  assert.match(editor, /value="12.5"/);
  assert.match(editor, /name="currency" value="USD"/);
  assert.doesNotMatch(editor, /aria-label="Currency"/);
  assert.doesNotMatch(await get("/discover"), /Watercolour/);
  await post("save", { ...product, id, published: "on" }, owner);
  checkShare(
    await get("/l/" + id + "?ref=discover"),
    base + "/l/" + id,
    product.cover,
  );
  await t.test("Guest login keeps a direct checkout item", async () => {
    assert.equal(props(await get("/l/" + id)).code, "");
    assert.equal(props(await get("/l/" + id + "/SAVE20")).code, "SAVE20");
    const html = await get("/checkout?id=" + id);
    assert.ok(html.includes("/login?next=/checkout&amp;product=" + id));
    const resume = await begin("login", {
      ...account(),
      next: "/checkout",
      product: id,
    });
    assert.equal(
      (await resume()).headers.get("location"),
      "/checkout?id=" + id,
    );
  });
  await post("save", { ...product, id }, buyer, 403);
  assert.match(await get("/discover?query=portrait"), /Watercolour/);
  await t.test(
    "Live listings replace samples and bookmarks persist",
    async () => {
      assert.match(await get("/"), /Watercolour/);
      assert.doesNotMatch(await get("/"), /Nansana/);
      assert.match(await get("/discover?category=shots"), /Watercolour/);
      assert.doesNotMatch(
        await get("/discover?category=shamba"),
        /Watercolour/,
      );
      for (const remove of ["", "1"]) {
        const res = await fetch(base + "/api/wishlist", {
          method: "POST",
          headers: { cookie: buyer, accept: "application/json" },
          body: new URLSearchParams({ id, remove }),
        });
        assert.equal(res.status, 204);
        assert.equal(
          (await get("/saved", buyer)).includes("Watercolour"),
          !remove,
        );
      }
      assert.match(await get("/dashboard", owner), /Weekly earnings/);
    },
  );
  assert.doesNotMatch(await get("/l/" + id, buyer), /Private tutorial/);
  assert.match(await get("/checkout?id=" + id, buyer), /Simulate payment/);
  await post("buy", { id }, buyer);
  assert.match(await get("/library", buyer), /Private tutorial/);
  assert.match(await get("/sales", owner), /12\.50/);

  const getProps = async (path, cookie) => props(await get(path, cookie));
  await t.test(
    "Every category level is browsable and price bounds use the selected currency",
    async () => {
      const taxonomy = JSON.parse(readFileSync("data/taxonomy.json", "utf8"));
      const directory = await get("/discover?categories=all");
      for (const root of taxonomy.filter((t) => !t.includes("/")))
        assert.ok(directory.includes("category=" + root + '"'), root);
      const path = "3d/3d-assets/accessories/bags";
      const update = (category) =>
        post("save", { ...product, id, category, published: "on" }, owner);
      await update(path);
      try {
        for (const category of [
          "3d",
          "3d/3d-assets",
          "3d/3d-assets/accessories",
          path,
          "build",
        ]) {
          const result = await getProps(
            "/discover?category=" +
              encodeURIComponent(category) +
              "&query=portrait&price=paid&kind=digital&currency=USD&min=12.50&max=12.50",
          );
          assert.deepEqual(
            result.rows.map((row) => row.id),
            [id],
          );
        }
        for (const filter of [
          "currency=USD&max=12.49",
          "currency=USD&min=12.51",
          "currency=UGX",
          "price=free",
          "kind=ebook",
          "language=Luganda",
          "verified=1",
          "category=3d%2F3d-assets%2Faccessories%2Fbelts",
          "category=%25",
          "query=%25",
        ]) {
          assert.equal(
            (await getProps("/discover?" + filter)).rows.length,
            0,
            filter,
          );
        }
        assert.match(
          await get("/products/" + id + "/edit", owner),
          /value="3d\/3d-assets\/accessories\/bags"/,
        );
        await post(
          "save",
          { ...product, id, category: "build/nonexistent" },
          owner,
          400,
        );
      } finally {
        await update(product.category);
      }
    },
  );
  await t.test(
    "Admins manage database categories and hidden branches without changing orders",
    async () => {
      const admin = await signIn("signup", { email: "review@example.org" });
      const dash = "/admin/categories";
      await checkReturn(dash, account());
      assert.equal(
        (await fetch(base + dash, { headers: { cookie: owner } })).status,
        404,
      );
      const api = async (body, expected = 200, cookie = admin) => {
        const res = await fetch(base + "/api/v1/categories", {
          method: "POST",
          headers: { cookie, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        assert.equal(res.status, expected, data.error || body.action);
        return data;
      };
      const catalog = async () =>
        JSON.parse(await get("/api/v2/categories", owner)).categories;
      const initial = await catalog();
      assert.equal(initial.length, 402);
      const allPaths = new Set(initial.map((row) => row.path));
      assert.ok(allPaths.has("education/secondary/a-level"));
      for (const path of JSON.parse(readFileSync("data/taxonomy.json", "utf8")))
        assert.ok(allPaths.has(path), path);
      const create = {
        action: "create",
        name: "Craft workshops",
        position: 1,
        featured: true,
        active: true,
      };
      await api(create, 403, owner);
      await api(create, 403, "");
      await api({ ...create, icon: "bad" }, 400);
      const png = (
        await sharp({
          create: { width: 30, height: 30, channels: 3, background: "green" },
        })
          .png()
          .toBuffer()
      ).toString("base64");
      const { path } = await api({ ...create, icon: png, image: png });
      await api(create, 409);
      const child = (
        await api({ ...create, parent: path, featured: false, name: "Weaving" })
      ).path;
      const remove = (path, version = 1, status = 200) =>
        api({ action: "delete", path, version }, status);
      await remove(path, 1, 409);
      const home = await getProps("/");
      assert.equal(home.categoryRows[0].path, path);
      const icon = "/api/category-image?id=" + home.categoryRows[0].icon;
      assert.equal(
        (await fetch(base + icon)).headers.get("content-type"),
        "image/webp",
      );
      assert.equal(
        (await fetch(base + "/" + child, { redirect: "manual" })).status,
        307,
      );
      assert.match(await get("/products/new", owner), /Craft workshops/);
      const move = (from, to, status = 200) =>
        api({ action: "move", from, to, product: id }, status);
      await move(product.category, child);
      await move(product.category, child, 409);
      await remove(child, 1, 409);
      assert.equal(
        (await getProps("/discover?category=" + path)).rows[0].id,
        id,
      );
      const dashboard = await getProps(dash + "?path=" + path, admin);
      assert.equal(dashboard.products.find((p) => p.id === id).category, child);
      assert.equal(dashboard.selected.name, create.name);
      const update = {
        ...create,
        action: "update",
        path,
        version: 1,
        name: "Craft classes",
        active: false,
      };
      await api(update);
      await api(update, 409);
      assert.ok(!(await catalog()).some((row) => row.path.startsWith(path)));
      assert.equal((await fetch(base + icon)).status, 404);
      assert.equal(
        (await getProps("/discover?category=" + child)).rows.length,
        0,
      );
      await post("save", { ...product, id, category: child }, owner, 400);
      assert.ok((await getProps("/l/" + id)).rows.length);
      await api({ ...update, version: 2, active: true });
      assert.ok(
        (await catalog()).some(
          (r) => r.path === path && r.name === update.name,
        ),
      );
      await move(child, product.category);
      await remove(child);
      await remove(path, 3);
      assert.equal((await catalog()).length, 402);
    },
  );
  await t.test(
    "Original routes, redirects and signed-in navigation",
    async () => {
      const routes =
        "/blog /help /mcp /features.md /widgets /charge /profile /settings /settings/password /settings/team /settings/advanced /settings/social_connections /affiliates /collaborators /followers /customers /emails /workflows /wishlists /checkout/discounts /checkout/upsells /payouts /payouts/taxes /dashboard/sales /dashboard/churn /dashboard/audience /dashboard/piracy_reports /products/new /cart_items_count /checkout";
      for (const path of routes.split(" ")) await get(path, owner);
      for (const path of [
        "/checkout",
        "/help/article/13-getting-paid",
        "/blog/p/gumroad-is-open-source",
      ])
        await get(path);
      assert.match(
        await get("/products/" + id + "/edit", owner),
        /Edit product/,
      );
      assert.doesNotMatch(await get("/", owner), />Log in<\/a>/);
      assert.match(await get("/pricing"), /<title[^>]*>Pricing \| AKIBA/);
      for (const [path, expected] of Object.entries({
        "/analytics": "/dashboard/sales",
        "/audience": "/dashboard/audience",
        "/posts": "/emails",
        "/purchases": "/library",
        "/users/sign_in": "/login",
        "/users/sign_up": "/signup",
        "/oauth/login": "/login",
        "/jobs": "/about",
        "/careers": "/about",
        "/gumclaw": "/about",
        "/embed": "/widgets",
        ["/product/" + id]: "/l/" + id,
        ["/products/" + id]: "/l/" + id,
      })) {
        const r = await fetch(base + path, { redirect: "manual" });
        assert.equal(r.status, 301, path);
        assert.equal(r.headers.get("location"), expected, path);
      }
    },
  );
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  await t.test(
    "Google signup and sign-in share one account without another registration step",
    async () => {
      const identity = { email: "google@example.org" };
      const first = await signIn("signup", { ...identity, next: "/library" });
      const { user, name } = await getProps("/account", first);
      assert.equal(name, "Alex Kato");
      assert.deepEqual(user.roles, ["customer", "vendor"]);
      assert.equal(user.vendorApproved, false);
      assert.equal(
        db
          .prepare("SELECT accepted FROM ak_customers WHERE member=?")
          .get(user.id).accepted,
        0,
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM ak_registrations").get().n,
        0,
      );
      for (const [next, target] of [
        ["/dashboard", "/dashboard"],
        ["//example.org", "/account"],
      ]) {
        const response = await fetch(
          base + "/signup?next=" + encodeURIComponent(next),
          {
            headers: { cookie: first },
            redirect: "manual",
          },
        );
        assert.equal(response.status, 303);
        assert.equal(response.headers.get("location"), target);
      }
      db.prepare(
        "UPDATE ak_customers SET full_name=?,accepted=? WHERE member=?",
      ).run("My chosen name", 123, user.id);
      const returning = await signIn("login", identity);
      const profile = await getProps("/account", returning);
      assert.equal(profile.user.id, user.id);
      assert.equal(profile.name, "My chosen name");
      assert.equal(
        db
          .prepare("SELECT accepted FROM ak_customers WHERE member=?")
          .get(user.id).accepted,
        123,
      );
    },
  );
  await t.test(
    "Verified legacy accounts keep their ID and cannot be rebound",
    async () => {
      const migration = await signIn("login", legacy);
      const { user } = await getProps("/account", migration);
      assert.deepEqual(user, {
        id: legacy.id,
        email: legacy.email,
        roles: ["customer", "vendor"],
        vendorStatus: "unverified",
        vendorApproved: false,
        canSell: false,
      });
      const linked = db
        .prepare("SELECT workos_id FROM members WHERE id=?")
        .get(legacy.id);
      assert.match(linked.workos_id, /^user_/);
      db.prepare("UPDATE members SET workos_id='another' WHERE id=?").run(
        legacy.id,
      );
      assert.equal(
        (await loggedOut(migration)).headers.get("location"),
        "/login?next=%2Fdashboard",
      );
      const conflict = await begin("login", legacy);
      assert.equal((await conflict()).status, 409);
    },
  );
  const sellerId = (await getProps("/dashboard", owner)).user.id;
  const stripe = new Stripe(secret);
  async function event(type, object, valid = true) {
    const payload = JSON.stringify({
      type,
      created: Math.floor(Date.now() / 1000),
      data: { object },
    });
    const signature = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: valid ? secret : randomUUID(),
    });
    const response = await fetch(base + "/api/stripe", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body: payload,
    });
    assert.equal(response.status, valid ? 200 : 400);
  }
  await t.test(
    "Webhook-first fulfillment, duplicate event and refund",
    async () => {
      const customer = await signIn("signup", account());
      const recipient = (await getProps("/library", customer)).user.id;
      const order = randomUUID();
      db.prepare("INSERT INTO intents VALUES(?,?,?,?)").run(
        order,
        recipient,
        JSON.stringify([
          { id, owner: sellerId, qty: 1, variant: "", price: 1250, fee: 175 },
        ]),
        Date.now(),
      );
      const session = {
        metadata: { app: "akiba", buyer: recipient, order },
        payment_status: "paid",
        amount_total: 1350,
        total_details: { amount_tax: 100 },
        payment_intent: "pi_test",
      };
      await event("checkout.session.completed", session, false);
      assert.equal((await getProps("/library", customer)).rows.length, 0);
      await event("checkout.session.completed", session);
      await event("checkout.session.completed", session);
      assert.equal((await getProps("/library", customer)).rows.length, 1);
      assert.equal(
        db.prepare("SELECT tax FROM receipts WHERE payment=?").get("pi_test")
          .tax,
        100,
      );
      await event("charge.refunded", {
        refunded: true,
        payment_intent: "pi_test",
      });
      assert.equal((await getProps("/library", customer)).rows.length, 0);
    },
  );
  await t.test(
    "Guest cart, versions, discounts, offers, file access and receipts",
    async () => {
      await post(
        "save",
        {
          ...product,
          title: "Canvas",
          price: "5",
          variants: "Small\nLarge",
          published: "on",
          category: "design",
        },
        owner,
      );
      const second = (await getProps("/products", owner)).rows.find(
        (p) => p.title === "Canvas",
      ).id;
      await post("discount", { code: "TEN", percent: 10 }, owner);
      await post("upsell", { id, offer: second }, owner);
      await post(
        "upload",
        {
          id: second,
          name: "sample.txt",
          content: Buffer.from("a file").toString("base64"),
        },
        owner,
      );
      const cart = await post("add", { id });
      assert.equal((await getProps("/checkout", cart)).offers[0].id, second);
      await post("add", { id: second, variant: "Large", qty: 2 }, cart);
      await post("coupon", { code: "ten" }, cart);
      assert.equal(
        JSON.parse(await get("/cart_items_count", cart)).cart_items_count,
        2,
      );
      const consumer = await signIn(
        "signup",
        { ...account(), next: "/checkout" },
        cart,
      );
      assert.match(await get("/checkout", consumer), /20.25/);
      const download = "/api/download?id=" + second;
      assert.equal(
        (await fetch(base + download, { headers: { cookie: consumer } }))
          .status,
        404,
      );
      await post(
        "message",
        { kind: "workflows", subject: "Welcome", body: "Thanks!" },
        owner,
      );
      await post("pay", {}, consumer);
      assert.equal(await get(download, consumer), "a file");
      assert.equal((await getProps("/checkout", consumer)).rows.length, 0);
      const library = await getProps("/library", consumer);
      assert.equal(library.rows.length, 2);
      assert.equal(library.messages[0].subject, "Welcome");
      const purchase = library.rows.find((r) => r.id === second);
      assert.equal(purchase.price, 900);
      assert.equal(purchase.qty, 2);
      await post("archive", { id: purchase.receipt }, consumer);
      assert.equal(
        (await getProps("/library?archived=1", consumer)).rows.length,
        1,
      );
      await post("unarchive", { id: purchase.receipt }, consumer);
      await post("refund", { id: purchase.receipt }, owner);
      assert.equal((await getProps("/library", consumer)).rows.length, 0);
      assert.equal(
        (await fetch(base + download, { headers: { cookie: consumer } }))
          .status,
        404,
      );
    },
  );
  await t.test(
    "Creator profile, followers, wishlist and broadcast",
    async () => {
      await post("profile", { name: "Anna", bio: "Painter" }, owner);
      await post("follow", { id: sellerId }, buyer);
      assert.match(await get("/creator/" + sellerId, buyer), /Painter/);
      assert.equal((await getProps("/followers", owner)).rows.length, 1);
      await post("wishlist", { id }, buyer);
      assert.equal((await getProps("/wishlists", buyer)).rows[0].id, id);
      await post(
        "message",
        { kind: "emails", subject: "New guide", body: "Available" },
        owner,
      );
      assert.equal(
        (await getProps("/library", buyer)).messages[0].subject,
        "New guide",
      );
    },
  );
  await t.test("Membership renewals, cancellation and tax ledger", async () => {
    await post(
      "save",
      { ...product, kind: "membership", title: "Members", published: "on" },
      owner,
    );
    const membership = (await getProps("/products", owner)).rows.find(
      (p) => p.kind === "membership",
    );
    await post("buy", { id: membership.id }, buyer);
    const sub = (await getProps("/library", buyer)).rows.find(
      (x) => x.id === membership.id,
    ).subscription;
    await event("invoice.paid", {
      id: "in_test",
      billing_reason: "subscription_cycle",
      subscription: sub,
      subtotal: 1250,
      total: 1300,
    });
    assert.match(await get("/api/ledger", owner), /in_test/);
    await event("customer.subscription.deleted", { id: sub });
    assert.equal(
      (await getProps("/library", buyer)).rows.filter(
        (r) => r.id === membership.id,
      ).length,
      0,
    );
  });

  await t.test(
    "Guest checkout and claiming purchases from the same browser",
    async () => {
      const customer = account();
      const cart = await post("add", { id });
      const visitor = await post("pay", { email: customer.email }, cart);
      const guestLibrary = await get("/library", visitor);
      assert.match(guestLibrary, /Private tutorial/);
      assert.ok(guestLibrary.includes("/signup?next=/library"));
      const claimed = await signIn(
        "signup",
        { ...customer, next: "/library" },
        visitor,
      );
      assert.match(await get("/library", claimed), /Private tutorial/);
      assert.equal(
        (
          await fetch(base + "/library", {
            headers: { cookie: visitor },
            redirect: "manual",
          })
        ).status,
        307,
      );
    },
  );
  await t.test("Account API and help article lookup", async () => {
    const api = async (path) => JSON.parse(await get("/api/v2/" + path, owner));
    assert.equal((await api("user")).user.id, sellerId);
    assert.equal((await api("products/" + id)).product.name, product.title);
    assert.equal((await api("help/articles")).count, 136);
    assert.match(
      (await api("help/articles/13-getting-paid")).help_article.content,
      /payout/i,
    );
    assert.ok((await api("sales/summary")).sales_count > 0);
  });

  await t.test("Product editor invitation, access and revocation", async () => {
    const editor = account();
    const session = await signIn("signup", editor);
    await approveVendor(base, signIn, session);
    await post(
      "contact",
      { kind: "team", email: editor.email, role: "editor" },
      owner,
    );
    const invitation = (await getProps("/settings/team", owner)).rows[0];
    const path = "/settings/team?invite=" + invitation.id;
    await checkReturn(path, editor);
    assert.equal((await getProps(path, session)).invitation.role, "editor");
    await post("join", { id: invitation.id }, session);
    assert.equal((await getProps("/products", session)).shared.length, 3);
    await post(
      "save",
      { ...product, id, published: "on", title: "Edited" },
      session,
    );
    assert.equal(
      (await getProps("/products/" + id + "/edit", owner)).rows[0].title,
      "Edited",
    );
    await post(
      "contact",
      { id: invitation.id, kind: "team", remove: 1 },
      owner,
    );
    await post("save", { ...product, id }, session, 403);
    assert.equal((await getProps("/products", session)).shared.length, 0);
  });

  await t.test("Public MCP discovery and documentation", async () => {
    async function rpc(method, params = {}) {
      const r = await fetch(base + "/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      assert.equal(r.status, 200);
      return (await r.json()).result;
    }
    assert.equal((await rpc("tools/list")).tools.length, 3);
    const products = await rpc("tools/call", {
      name: "discover",
      arguments: { query: "Edited" },
    });
    assert.match(products.content[0].text, /Edited/);
    assert.doesNotMatch(products.content[0].text, /Private tutorial/);
    const help = await rpc("tools/call", {
      name: "read_help",
      arguments: { slug: "13-getting-paid" },
    });
    assert.match(help.content[0].text, /payout/i);
  });
  await t.test(
    "Mobile Money storefront, escrow, referrals, vault and phased plans",
    async () => {
      async function api(path, body, cookie = owner, expected = 200) {
        const response = await fetch(base + "/api/v1/" + path, {
          headers: { cookie, "Content-Type": "application/json" },
          method: body ? "POST" : "GET",
          body: body ? JSON.stringify(body) : undefined,
        });
        if (response.status !== expected)
          assert.fail(
            path +
              " " +
              response.status +
              " " +
              (await response.text()).slice(0, 120),
          );
        return response;
      }
      await get("/wallet", owner);
      await get("/create", owner);
      const draft = {
        currency: "UGX",
        title: "Shilling draft",
        category: "scholar",
        price: "12500",
        kind: "ebook",
      };
      await post("save", { ...draft, price: "12500.01" }, owner, 400);
      await post("save", { ...draft, price: "999" }, owner, 400);
      await post("save", draft, owner);
      const item = (await getProps("/products", owner)).rows.find(
        (r) => r.title === draft.title,
      );
      assert.equal(item.price, 12500);
      assert.equal(item.mobile_draft, 1);
      assert.equal(item.published, 0);
      assert.doesNotMatch(await get("/discover"), /Shilling draft/);
      const draftId = item.id;
      await post("save", { ...draft, id: draftId }, buyer, 403);
      await post(
        "save",
        { ...draft, id: draftId, price: "15000", saveDraft: "1" },
        owner,
      );
      assert.equal(
        (await getProps("/products/" + draftId + "/edit", owner)).rows[0]
          .referrals,
        false,
      );
      const draftEditor = await get("/products/" + draftId + "/edit", owner);
      assert.match(draftEditor, /Link wallet to publish/);
      assert.match(draftEditor, /value="15000"/);
      assert.match(draftEditor, /name="currency" value="UGX"/);
      async function link(cookie, handle, phone) {
        const data = { handle, phone, name: handle, network: "mtn" };
        const { testCode } = await (
          await api("wallet", { ...data, action: "request" }, cookie)
        ).json();
        await api(
          "wallet",
          { ...data, action: "verify", code: "000000" },
          cookie,
          403,
        );
        await api(
          "wallet",
          { ...data, action: "verify", code: testCode },
          cookie,
        );
      }
      await api(
        "upload",
        { action: "begin", kind: "zip", name: "a.zip", bytes: 8 },
        "",
        401,
      );
      const { PDFDocument } = await import("pdf-lib");
      const pdf = await PDFDocument.create();
      for (let i = 0; i < 3; i++)
        pdf.addPage().drawText("AKIBA test page " + i);
      const bytes = Buffer.from(await pdf.save());
      async function upload(bytes, kind) {
        const { asset: id } = await (
          await api("upload", {
            action: "begin",
            name: "example." + kind,
            kind,
            bytes: bytes.length,
          })
        ).json();
        await api(
          "upload",
          { action: "part", id, part: 0, data: bytes.toString("base64") },
          buyer,
          404,
        );
        await api("upload", {
          action: "part",
          id,
          part: 0,
          data: bytes.toString("base64"),
        });
        await api("upload", { action: "finish", id });
        return id;
      }
      const asset = await upload(bytes, "pdf");
      const coverId = await upload(
        readFileSync("public/akiba-v2.jpg"),
        "cover",
      );
      const cover = "/api/product-cover?id=" + coverId;
      const withFile = {
        ...draft,
        price: "15000",
        asset0: asset,
        cover,
        store: "scholar",
        language: "English",
        id: draftId,
      };
      await post("save", withFile, owner);
      const savedDraft = (
        await getProps("/products/" + draftId + "/edit", owner)
      ).rows[0];
      assert.equal(savedDraft.draftFiles.Basic.asset, asset);
      assert.equal(savedDraft.cover, cover);
      assert.equal((await fetch(base + cover)).status, 404);
      assert.equal(
        (await fetch(base + cover, { headers: { cookie: owner } })).headers.get(
          "content-type",
        ),
        "image/webp",
      );
      assert.equal(
        (await fetch(base + "/api/product-cover?id=" + asset)).status,
        404,
      );
      await post("save", { ...withFile, id: "", cover: "" }, buyer, 403);
      await post(
        "save",
        { ...withFile, cover: "/api/product-cover?id=" + asset },
        owner,
        400,
      );
      await api("publish", {}, owner, 403);
      await api(
        "wallet",
        { action: "request", network: "mtn", phone: "0779999001" },
        owner,
        403,
      );
      await link(owner, "kintu", "0771230001");
      await link(buyer, "promoter", "0771230002");
      const voice = await upload(
        readFileSync("public/afro-fusion.mp3"),
        "voice",
      );
      const listing = async (category, options) =>
        (
          await api("publish", {
            category,
            options,
            voice,
            language: "Luganda",
            currency: "UGX",
            title: "Makerere " + category,
            installments: true,
          })
        ).json();
      for (const invalid of [
        { currency: "USD" },
        { kind: "membership" },
        { options: [{ asset, price: 1000.5 }] },
      ])
        await api(
          "publish",
          {
            title: "Invalid price or type",
            category: "scholar",
            language: "English",
            options: [{ asset, price: 15000 }],
            ...invalid,
          },
          owner,
          400,
        );
      await api("visibility", { id: draftId, publish: true }, owner, 404);
      const complete = {
        cover,
        draftId,
        referrals: true,
        kind: "ebook",
        currency: "UGX",
        category: "scholar/study-guides",
        options: [{ asset, price: 15000 }],
        voice,
        language: "Luganda",
        title: "Makerere scholar/study-guides",
      };
      const scholar = await (await api("publish", complete)).json();
      assert.equal(scholar.id, draftId);
      await api("publish", complete, owner, 403);
      await post("save", { ...draft, id: draftId }, owner, 403);
      const market = async (cookie) => getProps("/earn", cookie);
      assert.equal((await market(owner)).rows.length, 0);
      assert.equal((await market(buyer)).rows[0].id, scholar.id);
      assert.match(await get("/earn?q=Makerere", buyer), /ref(=|%3D)promoter/);
      assert.equal((await getProps("/earn?q=absentterm")).rows.length, 0);
      assert.equal((await getProps("/earn?view=vendor")).stats, undefined);
      const setting = { product: scholar.id, active: false };
      await api("referrals", setting, buyer, 403);
      await api("referrals", setting, owner);
      assert.equal((await market(buyer)).rows.length, 0);
      assert.equal((await getProps(scholar.path)).mobile.referrals, false);
      await api("referrals", { ...setting, active: true }, owner);
      const page = await fetch(base + scholar.path);
      assert.equal(page.status, 200);
      const guest = page.headers.get("set-cookie").split(";")[0];
      assert.match(guest, /ak_device=/);
      const html = await page.text();
      checkShare(html, base + scholar.path, base + cover);
      assert.equal(
        (await fetch(base + cover)).headers.get("content-type"),
        "image/webp",
      );
      assert.equal((await getProps(scholar.path)).mobile.tiers.length, 1);
      assert.match(html, /UGX 15,000/);
      assert.ok(!html.includes(asset) && !html.includes("771230001"));
      assert.equal(
        (await getProps("/discover?query=Luganda")).rows[0].slug,
        scholar.path.split("/").pop(),
      );
      await post("add", { id: scholar.id }, buyer, 400);
      await post("buy", { id: scholar.id }, buyer, 400);
      assert.equal(
        (
          await (
            await api("preview?id=" + scholar.id + "&audio=1", null, guest)
          ).arrayBuffer()
        ).byteLength,
        readFileSync("public/afro-fusion.mp3").length,
      );
      const preview = await api(
        "preview?id=" + scholar.id + "&page=3",
        null,
        guest,
      );
      assert.equal(preview.headers.get("content-type"), "image/webp");
      const referralUrl = scholar.path + "?ref=promoter";
      await get(referralUrl, guest);
      await get(referralUrl, guest);
      await get(referralUrl, owner);
      await get(referralUrl, buyer);
      assert.equal((await getProps(scholar.path, guest)).referrer, "promoter");
      const earningsReport = async (cookie, view) =>
        (await getProps("/earn?view=" + view, cookie)).stats;
      assert.equal((await earningsReport(buyer, "affiliate")).total.visits, 1);
      const alerts = async (cookie) =>
        (
          await (
            await fetch(base + "/api/sale-alerts", { headers: { cookie } })
          ).json()
        ).alerts;
      assert.equal((await fetch(base + "/api/sale-alerts")).status, 401);
      assert.ok((await alerts(owner)).some((r) => r.currency === "USD"));
      const data = {
        phone: "0751230003",
        network: "airtel",
        name: "Janet",
        tier: "Full access",
        amount: 15000,
        product: scholar.id,
        ref: "promoter",
        requestKey: randomUUID(),
      };
      const checkout = async (body) =>
        (await (await api("checkout", body, guest, 202)).json()).id;
      const approve = async (id) =>
        api("simulate?id=" + id, { approve: true }, guest);
      await api("checkout", { ...data, amount: 1 }, guest, 409);
      const sale = await checkout(data);
      assert.equal(await checkout(data), sale);
      assert.equal(
        (await alerts(buyer)).filter((r) => r.currency === "UGX").length,
        0,
      );
      await api("file?id=" + sale, null, guest, 403);
      await api("simulate?id=" + sale, { approve: true }, buyer, 404);
      await Promise.all([approve(sale), approve(sale)]);
      await api("file?id=" + sale, null, buyer, 404);
      const delivered = await PDFDocument.load(
        await (await api("file?id=" + sale, null, guest)).arrayBuffer(),
      );
      assert.equal(delivered.getPageCount(), 3);
      assert.equal(delivered.getAuthor(), "AKIBA");
      assert.equal((await getProps("/vault", guest)).rows[0].status, "paid");
      const wallet = await getProps("/wallet", owner);
      const overview = (await getProps("/dashboard", owner)).vendor;
      assert.equal(overview.ugxSales, 15000);
      assert.equal(overview.products.find((p) => p.id === scholar.id).sales, 1);
      assert.equal(wallet.transfers.length, 1);
      assert.equal(wallet.transfers[0].amount, 12000);
      assert.equal(wallet.transfers[0].status, "held");
      assert.equal(
        (await getProps("/wallet", buyer)).transfers[0].amount,
        1500,
      );
      const vendor = await earningsReport(owner, "vendor");
      const promoter = await earningsReport(buyer, "affiliate");
      assert.equal(vendor.total.earnings, 12000);
      assert.equal(vendor.total.referred, 1);
      assert.equal(vendor.total.held, 12000);
      assert.equal(vendor.recent[0].promoter, "promoter");
      assert.equal(promoter.total.paid, 1500);
      assert.equal(promoter.total.earnings, 1500);
      const denied = await fetch(base + "/earn?view=vendor", {
        headers: { cookie: buyer },
        redirect: "manual",
      });
      assert.equal(denied.status, 307);
      assert.equal(denied.headers.get("location"), "/account?apply=1");
      assert.doesNotMatch(
        JSON.stringify(promoter),
        /Janet|751230003|buyer_name|browser/,
      );
      for (const [cookie, amount] of [
        [owner, 12000],
        [buyer, 1500],
      ]) {
        const inbox = (await alerts(cookie)).filter(
          (r) => r.currency === "UGX",
        );
        assert.equal(inbox.length, 1);
        assert.equal(inbox[0].amount, amount);
      }
      const archive = Buffer.from("504b03040a000000", "hex");
      const premium = await upload(archive, "zip");
      const plan = await listing("build/house-plans", [
        { asset, price: 80000 },
        { asset, price: 250000 },
        { asset: premium, price: 650000 },
      ]);
      await get(plan.path);
      const filtered = await getProps(
        "/discover?language=Luganda&currency=UGX&min=15000&max=80000&sort=highest",
      );
      assert.deepEqual(
        filtered.rows.map((r) => r.id),
        [plan.id, scholar.id],
      );
      assert.equal(
        (await getProps("/discover?category=build&currency=UGX")).rows[0].id,
        plan.id,
      );
      const basic = await checkout({
        ...data,
        product: plan.id,
        tier: "Basic",
        amount: 80000,
        requestKey: randomUUID(),
      });
      await approve(basic);
      await api("file?id=" + basic, null, guest, 403);
      await api("file?id=" + basic + "&page=2", null, guest);
      await api("file?id=" + basic + "&page=4", null, guest, 404);
      const declined = await checkout({ ...data, requestKey: randomUUID() });
      await api("simulate?id=" + declined, { approve: false }, guest);
      await api("file?id=" + declined, null, guest, 403);
      const deposit = await checkout({
        ...data,
        product: plan.id,
        tier: "Premium",
        deposit: true,
        amount: 195000,
        requestKey: randomUUID(),
      });
      await approve(deposit);
      await api("file?id=" + deposit, null, guest, 403);
      await api("file?id=" + deposit + "&page=2", null, guest, 403);
      await api("file?id=" + deposit + "&page=1", null, guest);
      const balance = {
        parent: deposit,
        phone: data.phone,
        network: data.network,
        amount: 455000,
        requestKey: randomUUID(),
      };
      const rest = await checkout(balance);
      assert.equal(
        await checkout({ ...balance, requestKey: randomUUID() }),
        rest,
      );
      await approve(rest);
      const stats = (await earningsReport(buyer, "affiliate")).total;
      assert.equal(stats.sales, 3);
      assert.equal(stats.earnings, 74500);
      assert.equal(stats.gross, 745000);
      assert.equal(
        (await earningsReport(owner, "vendor")).total.earnings,
        596000,
      );
      await api("checkout", { ...data, requestKey: randomUUID() }, guest, 429);
      assert.deepEqual(
        Buffer.from(
          await (await api("file?id=" + rest, null, guest)).arrayBuffer(),
        ),
        archive,
      );
      assert.equal(
        db
          .prepare(
            "SELECT event FROM ak_postings GROUP BY event HAVING SUM(delta)<>0",
          )
          .all().length,
        0,
      );
      await api(
        "review",
        { action: "verify", subject: "kintu", reason: "Test" },
        buyer,
        403,
      );
      const reviewer = await signIn("signup", { email: "review@example.org" });
      await api(
        "categories",
        {
          action: "move",
          product: plan.id,
          from: "build/house-plans",
          to: "books/fiction",
        },
        reviewer,
      );
      const reclassified = (await getProps(plan.path)).rows[0];
      assert.equal(reclassified.category, "books/fiction");
      assert.equal(reclassified.store_key, "build");
      await api("file?id=" + basic, null, guest, 403);
      await api("file?id=" + basic + "&page=2", null, guest);
      await api(
        "review",
        { action: "verify", subject: "kintu", reason: "Fixture verification" },
        reviewer,
      );
      assert.equal((await getProps("/wallet", owner)).wallet.verified, 1);
      await api("dispute?id=" + sale, { reason: "Missing exercises" }, guest);
      assert.equal((await getProps("/review", reviewer)).cases.length, 1);
      db.prepare("UPDATE ak_transfers SET due=0 WHERE status='held'").run();
      const cron = base + "/api/v1/reconcile";
      const headers = {
        authorization: "Bearer " + secret,
        "Content-Type": "application/json",
      };
      const before = await (await fetch(cron, { headers })).json();
      assert.ok(before.differences.length);
      assert.equal(
        db
          .prepare(
            "SELECT status FROM ak_transfers WHERE order_id=? AND role='creator'",
          )
          .get(sale).status,
        "held",
      );
      await api(
        "review",
        { action: "dismiss", subject: sale, reason: "Resolved" },
        reviewer,
      );
      const report = await fetch(base + "/api/v1/reconcile", {
        headers: { authorization: "Bearer " + secret },
      });
      assert.equal(report.status, 200);
      assert.equal(
        (await getProps("/wallet", owner)).transfers.every(
          (x) => x.status === "paid",
        ),
        true,
      );
      const statements = (await report.json()).differences.map((x) => ({
        reference: x.reference,
        amount: x.internal,
        kind: x.kind,
        currency: "UGX",
      }));
      const imported = await fetch(cron, {
        headers,
        method: "POST",
        body: JSON.stringify({ entries: statements }),
      });
      assert.deepEqual((await imported.json()).differences, []);
      await api("dispute?id=" + rest, { reason: "Disputed plan" }, guest);
      await api(
        "review",
        { action: "uphold", subject: deposit, reason: "Fixture" },
        reviewer,
      );
      await api("file?id=" + rest, null, guest, 403);
      await api("visibility", { id: plan.id, publish: true }, owner, 404);
      assert.equal(
        (await earningsReport(buyer, "affiliate")).total.earnings,
        9500,
      );
      assert.equal((await earningsReport(owner, "vendor")).total.sales, 2);
      assert.equal(
        (await alerts(buyer)).filter((r) => r.currency === "UGX").length,
        2,
      );
      db.prepare("UPDATE ak_licenses SET revoked=1").run();
      await api("file?id=" + sale, null, guest, 403);
    },
  );
  await t.test(
    "Premium charges the seller separately and rotates only active listings",
    async (t) => {
      const row = {
        title: "Premium course",
        body: "A course",
        category: "books",
        published: "on",
        price: "5",
        currency: "USD",
      };
      await post("save", row, owner);
      const admin = await signIn("signup", { email: "review@example.org" });
      const savePackage = async (data, expected = 200, cookie = admin) => {
        const r = await fetch(base + "/api/v1/packages", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify(data),
        });
        const body = await r.json();
        assert.equal(r.status, expected, JSON.stringify(body));
        return body;
      };
      await t.test(
        "Only admins can configure and publish vendor packages",
        async () => {
          const dash = "/admin/packages";
          await checkReturn(dash, account());
          assert.equal(
            (await fetch(base + dash, { headers: { cookie: owner } })).status,
            404,
          );
          const initial = (await getProps(dash, admin)).packages;
          assert.deepEqual(
            initial.map((p) => p.plan),
            ["weekly", "monthly", "yearly"],
          );
          assert.ok(initial.every((p) => !p.published && p.amount === null));
          assert.deepEqual((await getProps("/premium", owner)).offers, []);
          const draft = {
            ...initial[0],
            name: "Spotlight",
            description: "One product for a week",
          };
          await savePackage(draft, 403, owner);
          await savePackage(draft, 403, "");
          await savePackage({ ...draft, plan: "mode" }, 400);
          await savePackage({ ...draft, name: " " }, 400);
          for (const amount of [null, -1, 999, 1000.5, 100000001, "2000"]) {
            await savePackage({ ...draft, published: true, amount }, 400);
          }
          const hidden = await savePackage(draft);
          assert.doesNotMatch(await get("/sell"), /Spotlight/);
          assert.deepEqual((await getProps("/premium", owner)).offers, []);
          await savePackage({ ...draft, amount: 7000 }, 409);
          const visible = await savePackage({
            ...hidden,
            published: true,
            amount: 6200,
          });
          assert.deepEqual((await getProps("/sell")).offers, [visible]);
          assert.deepEqual((await getProps("/premium", owner)).offers, [
            visible,
          ]);
          assert.match(await get("/sell"), /One product for a week/);
        },
      );
      const manage = await getProps("/premium", owner);
      const product = manage.products.find((p) => p.title === row.title).id;
      const go = async (data, cookie = owner, expected = 200) => {
        const r = await fetch(base + "/api/v1/premium", {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify(data),
        });
        const body = await r.json();
        assert.equal(r.status, expected, JSON.stringify(body));
        return body;
      };
      const sub = {
        action: "subscribe",
        product,
        phone: "0771299009",
        network: "mtn",
        provider: "momo",
        plan: "weekly",
        version: manage.offers[0].version,
        amount: 6200,
        requestKey: randomUUID(),
      };
      await go(sub, "", 401);
      await go(sub, buyer, 403);
      await go({ ...sub, amount: 1 }, owner, 409);
      const paused = await savePackage({
        ...manage.offers[0],
        published: false,
      });
      await go({ ...sub, version: paused.version }, owner, 409);
      const weekly = await savePackage({
        ...paused,
        published: true,
        amount: 5000,
      });
      await go(sub, owner, 409);
      await go({ ...sub, amount: weekly.amount }, owner, 409);
      sub.amount = weekly.amount;
      sub.version = weekly.version;
      const first = await go(sub);
      assert.equal((await go(sub)).id, first.id);
      await go({ ...sub, requestKey: randomUUID() }, owner, 409);
      const sponsored = async (path = "/") =>
        (await getProps(path)).rows
          .filter((item) => item.sponsored)
          .map((item) => item.id);
      assert.deepEqual(await sponsored(), []);
      const approve = { action: "simulate", id: first.id, approve: true };
      await go(approve, buyer, 404);
      await go(approve);
      await go(approve);
      assert.deepEqual(await sponsored(), [product]);
      await savePackage({ ...weekly, amount: 8100, published: false });
      const afterPause = await getProps("/premium", owner);
      assert.deepEqual(afterPause.offers, []);
      assert.equal(
        afterPause.current.find((c) => c.id === first.id).amount,
        5000,
      );
      assert.deepEqual(await sponsored("/discover?category=books"), [product]);
      assert.deepEqual(await sponsored("/discover?currency=UGX"), []);
      assert.deepEqual(await sponsored("/discover?sort=price"), []);
      assert.equal(
        (await getProps("/discover")).rows.filter((p) => p.id === product)
          .length,
        1,
      );
      assert.match(await get("/"), /Sponsored/);
      await post("save", { ...row, id: product, published: "" }, owner);
      assert.deepEqual(await sponsored(), []);
      await post("save", { ...row, id: product }, owner);
      const check = () =>
        db.prepare("SELECT * FROM ak_promotions WHERE id=?").get(first.id);
      const paid = db
        .prepare("SELECT paid FROM ak_orders WHERE id=?")
        .get(first.id).paid;
      assert.equal(check().paid_until - paid, 7 * 86400000);
      assert.equal(
        db
          .prepare(
            "SELECT sum(delta) AS n FROM ak_postings WHERE order_id=? AND account='platform'",
          )
          .get(first.id).n,
        5000,
      );
      for (const table of ["ak_transfers", "ak_licenses"])
        assert.equal(
          db
            .prepare("SELECT count(*) AS n FROM " + table + " WHERE order_id=?")
            .get(first.id).n,
          0,
        );
      db.prepare("UPDATE ak_promotions SET paid_until=1 WHERE id=?").run(
        first.id,
      );
      assert.deepEqual(await sponsored(), []);
      const monthly = await savePackage({
        plan: "monthly",
        version: 0,
        amount: 15000,
        name: "Featured month",
        description: "",
        published: true,
      });
      const yearly = await savePackage({
        plan: "yearly",
        version: 0,
        amount: 150000,
        name: "Annual",
        description: "",
        published: true,
      });
      const second = await go({
        ...sub,
        version: monthly.version,
        plan: "monthly",
        amount: 15000,
        requestKey: randomUUID(),
      });
      assert.equal(
        (await go({ ...approve, id: second.id, approve: false })).status,
        "failed",
      );
      const third = await go({
        ...sub,
        provider: "stripe",
        plan: "yearly",
        version: yearly.version,
        amount: 150000,
        requestKey: randomUUID(),
      });
      assert.equal(third.url, "https://checkout.stripe.test/" + third.id);
      const invoice = {
        currency: "ugx",
        status: "paid",
        amount_paid: 15000000,
        lines: {
          data: [{ period: { end: Math.floor(Date.now() / 1000) + 31536000 } }],
        },
        parent: {
          subscription_details: {
            subscription: "sub_" + third.id,
            metadata: { app: "akiba-premium", promotion: third.id },
          },
        },
      };
      await event("invoice.paid", invoice, false);
      await event("invoice.paid", { ...invoice, amount_paid: 5 });
      assert.deepEqual(await sponsored(), []);
      await event("invoice.paid", invoice);
      assert.deepEqual(await sponsored(), [product]);
      await savePackage({ ...yearly, amount: 200000, published: false });
      const renewal = structuredClone(invoice);
      renewal.lines.data[0].period.end += 31536000;
      await event("invoice.paid", renewal);
      await event("invoice.paid", invoice);
      const cancel = { action: "cancel", id: third.id };
      await go(cancel, buyer, 404);
      await go(cancel);
      const [active] = (await getProps("/premium", owner)).current;
      assert.equal(active.status, "ending");
      assert.equal(active.paid_until, renewal.lines.data[0].period.end * 1000);
      assert.deepEqual(await sponsored(), [product]);
      await event("customer.subscription.deleted", {
        id: "sub_" + third.id,
        metadata: invoice.parent.subscription_details.metadata,
      });
      assert.deepEqual(await sponsored(), []);
    },
  );
  await t.test(
    "Device files are private and saved with new USD and free products",
    async () => {
      const seller = await signIn("login", account());
      await approveVendor(base, signIn, seller);
      for (const [currency, price] of [
        ["UGX", "0"],
        ["USD", "6.25"],
      ]) {
        const title = "Local attachment " + currency;
        const fileContent = Buffer.from("Private file " + currency).toString(
          "base64",
        );
        await post(
          "save",
          { title, price, currency, filename: "notes.txt", fileContent },
          seller,
        );
        const p = (await getProps("/products", seller)).rows.find(
          (row) => row.title === title,
        );
        const download = "/api/download?id=" + p.id;
        assert.equal(await get(download, seller), "Private file " + currency);
        assert.equal(
          (await fetch(base + download, { headers: { cookie: buyer } })).status,
          404,
        );
        assert.equal((await fetch(base + download)).status, 401);
        await post("save", { title, price, currency: "USD", id: p.id }, seller);
        assert.equal(await get(download, seller), "Private file " + currency);
      }
    },
  );
  await scholarTests(t, {
    db,
    base,
    getProps,
    owner,
    buyer,
    signIn,
    account,
    product: id,
  });
  await eventTests(t, {
    db,
    base,
    get,
    getProps,
    owner,
    buyer,
    signIn,
    account,
  });
});

test("Gateway verifies references and amounts before fulfilling signed callbacks", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "akiba-"));
  const port = 14000 + Math.floor(Math.random() * 6000),
    base = "http://127.0.0.1:" + port;
  const secret = randomUUID(),
    file = join(dir, "gw.sqlite");
  const server = spawn(
    process.execPath,
    [
      "--require",
      "./tests/gateway-fixture.cjs",
      "--require",
      "./tests/workos-fixture.cjs",
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "127.0.0.1",
      "-p",
      String(port),
    ],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        VERCEL: "",
        APP_URL: base,
        SUPABASE_DB_URL: "",
        DATABASE_URL: "",
        POSTGRES_URL: "",
        SQLITE_FILE: file,
        ...noKaCyber,
        PAWAPAY_TOKEN: "fixture",
        PAWAPAY_LIVE: "0",
        AKIBA_SIMULATOR: "0",
        MOMO_CALLBACK_SECRET: secret,
        CRON_SECRET: secret,
        WORKOS_CLIENT_ID: "client_fixture",
        WORKOS_API_KEY: "sk_test_" + randomUUID(),
        WORKOS_COOKIE_PASSWORD: randomUUID(),
        RESEND_API_KEY: "mail-fixture",
        MAIL_FROM: "tickets@example.org",
        AKIBA_SUPERADMIN_EMAIL: "",
        AKIBA_REVIEWERS: "review@example.org",
      },
    },
  );
  t.after(() => {
    server.kill();
    rmSync(dir, { recursive: true, force: true });
  });
  let cookie;
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(base + "/vault");
      if (r.ok) {
        cookie = r.headers.get("set-cookie").split(";")[0];
        break;
      }
    } catch {}
    await delay(125);
  }
  assert.ok(cookie);
  const db = new DatabaseSync(file);
  t.after(() => db.close());
  db.exec(`
 INSERT INTO members(id,email) VALUES ('creator','seller@example.org');
 INSERT INTO ak_wallets(member,handle,phone,network,display_name,verified,created) VALUES('creator','creator','256771230001','mtn','Jane',1,0);
 INSERT INTO members(id,email) VALUES ('fixture-reviewer','mockreviewer@example.org');
 INSERT INTO ak_vendor_applications(id,member,email,legal_name,business,registration,country,city,phone,goods,beneficiary,wallet_phone,submitted,state,reviewer,reviewed,evidence) SELECT m.id,m.id,m.email,'Example','','','Uganda','Kampala','+256771230001','Books','Example',w.phone,0,'approved','fixture-reviewer',0,'CASE-TEST' FROM members m JOIN ak_wallets w ON w.member=m.id WHERE m.id='creator';
 INSERT INTO products VALUES('product','creator','Guide','Example',12000,'',1,0);
 INSERT INTO details VALUES('product','digital','scholar','','');
 INSERT INTO ak_assets VALUES('asset','creator','guide.pdf','pdf',1000,1,3,0);
 INSERT INTO ak_listings VALUES('product','guide','English',NULL,'asset',0,'','scholar');
 INSERT INTO ak_tiers VALUES('product','Full access','Guide',12000,'asset');
 `);
  const post = (path, payload, signed = false) => {
    const body = JSON.stringify(payload);
    return fetch(base + "/api/v1/" + path, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        "x-callback-signature": signed
          ? createHmac("sha256", secret).update(body).digest("hex")
          : "",
      },
      body,
    });
  };
  for (const phone of ["0751230004", "0751230003"]) {
    const r = await post("checkout", {
      phone,
      network: "airtel",
      name: "Test",
      tier: "Full access",
      amount: 12000,
      product: "product",
      requestKey: randomUUID(),
    });
    assert.equal(r.status, 202);
    const { id: depositId } = await r.json();
    assert.equal(
      (await post("simulate?id=" + depositId, { approve: true })).status,
      403,
    );
    assert.equal((await post("webhooks/momo", { depositId })).status, 403);
    const callback = () => post("webhooks/momo", { depositId }, true);
    if (phone.endsWith("4")) {
      assert.equal((await callback()).status, 409);
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM ak_licenses").get().n,
        0,
      );
    } else {
      assert.equal((await callback()).status, 204);
      assert.equal((await callback()).status, 204);
      assert.deepEqual(
        { ...db.prepare("SELECT amount,status FROM ak_transfers").get() },
        { amount: 9600, status: "paid" },
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM ak_licenses").get().n,
        1,
      );
    }
  }
  await t.test(
    "Ticket scheduler recovers closed checkouts, refund retries and failures",
    async () => {
      await gatewayEventTests(base, secret, async (sql) =>
        db.prepare(sql).all(),
      );
    },
  );
});

test("Phone PDF and cover can be published with checkout paused", async (t) => {
  const { base, get, post, signIn, account } = await storefront(t, false);
  const seller = await signIn("signup", account());
  await approveVendor(base, signIn, seller);
  const other = await signIn("login", account());
  const request = (action, data, cookie = seller) =>
    fetch(base + "/api/v1/" + action, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  async function send(action, data) {
    const r = await request(action, data);
    const result = await r.json();
    assert.equal(r.status, 200, JSON.stringify(result));
    return result;
  }
  async function upload(bytes, kind, name) {
    const { asset: id } = await send("upload", {
      action: "begin",
      name,
      kind,
      bytes: bytes.length,
    });
    const chunk = 1024 * 1024;
    for (let i = 0; i < bytes.length; i += chunk)
      await send("upload", {
        action: "part",
        id,
        part: i / chunk,
        data: bytes.subarray(i, i + chunk).toString("base64"),
      });
    await send("upload", { action: "finish", id });
    return id;
  }
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.addPage().drawText("Private book");
  await doc.attach(new Uint8Array(randomBytes(2200000)), "supplement.bin");
  const bytes = Buffer.from(await doc.save());
  assert.ok(bytes.length > 2 * 1024 * 1024);
  const info = await productFile(
    new File([bytes], "7629", { type: "application/octet-stream" }),
  );
  assert.deepEqual(info, { name: "7629.pdf", kind: "pdf" });
  await assert.rejects(
    productFile(new File(["text"], "wrong.pdf")),
    /wrong.pdf/,
  );
  const asset = await upload(bytes, info.kind, info.name);
  const coverId = await upload(
    readFileSync("public/akiba-v2.jpg"),
    "cover",
    "cover.jpg",
  );
  const cover = "/api/product-cover?id=" + coverId;
  const book = {
    title: "Phone book",
    category: "books",
    store: "books",
    kind: "ebook",
    language: "English",
    currency: "UGX",
    price: "12500",
    cover,
  };
  await post("save", { ...book, asset0: asset, saveDraft: "1" }, seller);
  const products = await get("/products", seller);
  const draftId = products.match(/products\/([a-f0-9-]{36})\/edit/)[1];
  assert.match(
    await get("/products/" + draftId + "/edit", seller),
    /Publish listing/,
  );
  assert.equal((await fetch(base + cover)).status, 404);
  const data = { ...book, draftId, options: [{ price: 12500, asset }] };
  assert.equal((await request("publish", data, "")).status, 401);
  assert.equal((await request("publish", data, other)).status, 403);
  const { path, id, checkout } = await send("publish", data);
  assert.equal(checkout, "platform");
  assert.equal(path, "/l/" + draftId);
  const page = await get(path);
  assert.match(page, /UGX checkout is paused across AKIBA/);
  assert.doesNotMatch(page, /Check KaCyberPay settings|KACYBER_API_KEY/);
  const sellerPage = await get(path, seller);
  assert.match(sellerPage, /buyers can use this same link/);
  assert.doesNotMatch(
    sellerPage,
    /Link wallet to accept payments|Check KaCyberPay settings/,
  );
  const reviewer = await signIn("login", { email: "review@example.org" });
  assert.match(await get(path, reviewer), /href="\/admin\/settings#checkout"/);
  assert.doesNotMatch(page, /Pay with Mobile Money|\/@null\//);
  assert.ok((await get("/discover")).includes('href="' + path + '"'));
  assert.match(await get("/wallet", seller), /Unpublish/);
  assert.equal(
    (await fetch(base + cover)).headers.get("content-type"),
    "image/webp",
  );
  assert.equal(
    (await fetch(base + "/api/v1/preview?id=" + id)).headers.get(
      "content-type",
    ),
    "image/webp",
  );
  assert.equal((await request("checkout", { product: id }, other)).status, 503);
  assert.equal(
    (
      await fetch(base + "/api/download?id=" + id, {
        headers: { cookie: other },
      })
    ).status,
    404,
  );
  assert.equal(
    (await request("visibility", { id, publish: false }, other)).status,
    403,
  );
  await send("visibility", { id, publish: false });
  assert.equal((await fetch(base + path)).status, 404);
  await send("visibility", { id, publish: true });
  await get(path);
  const free = {
    ...book,
    price: "0",
    title: "Free book",
    pdfAsset: asset,
    published: "on",
  };
  await post("save", { ...free, cover: "" }, other, 403);
  await post("save", { ...free, pdfAsset: coverId }, seller, 403);
  await post("save", free, seller);
  const freeId = (await get("/products", seller)).match(
    /products\/([a-f0-9-]{36})\/edit/,
  )[1];
  const download = base + "/api/download?id=" + freeId;
  assert.equal(
    (await fetch(download, { headers: { cookie: other } })).status,
    404,
  );
  await post("buy", { id: freeId }, other);
  const downloaded = await fetch(download, { headers: { cookie: other } });
  assert.equal(downloaded.status, 200);
  assert.match(
    downloaded.headers.get("content-disposition"),
    /filename="Free book\.pdf"/,
  );
  const library = await get("/library", other);
  assert.match(library, /Download PDF/);
  assert.doesNotMatch(library, /7629\.pdf/);
  assert.ok(bytes.equals(Buffer.from(await downloaded.arrayBuffer())));
  await send("manage-product", { id: freeId, action: "delete" });
  assert.equal((await fetch(base + "/l/" + freeId)).status, 404);
  const retained = await fetch(download, { headers: { cookie: other } });
  assert.equal(retained.status, 200);
  assert.ok(bytes.equals(Buffer.from(await retained.arrayBuffer())));
});

test("Vendor event publication and private support during payment downtime", async (t) => {
  const { base, get, signIn, account, post } = await storefront(t, false);
  const seller = await signIn("signup", account()),
    other = await signIn("login", account()),
    admin = await signIn("login", { email: "review@example.org" });
  await approveVendor(base, signIn, seller);
  await approveVendor(base, signIn, other);
  const props = async (path, cookie) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const send = async (path, body, cookie, expected = 200) => {
    const res = await fetch(base + "/api/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    assert.equal(res.status, expected, path + " " + JSON.stringify(json));
    return json;
  };
  const time = (h) =>
    new Date(Date.now() + (h + 3) * 3600000).toISOString().slice(0, 16);
  const event = {
    title: "Community forum",
    starts: time(24),
    ends: time(27),
    venue: "Kampala",
    organizer: "Makers",
    contact: "test@example.org",
    description: "Discussion",
    capacity: 20,
    types: [{ name: "General", capacity: 20, price: 12500 }],
    publish: true,
  };
  await t.test(
    "Anonymous users cannot publish, see vendor pages or submit tickets",
    async () => {
      for (const path of [
        "/dashboard",
        "/events/new",
        "/events/manage",
        "/products",
        "/support",
        "/premium",
        "/create",
      ]) {
        const r = await fetch(base + path, { redirect: "manual" });
        assert.equal(
          new URL(r.headers.get("location"), base).pathname,
          "/login",
          path,
        );
      }
      await send("events/save", event, "", 401);
      await send("v1/publish", {}, "", 401);
      await send("v1/support", {}, "", 401);
      const res = await fetch(base + "/api/save", {
        method: "POST",
        redirect: "manual",
        body: new URLSearchParams({
          title: "Guest listing",
          body: "sample",
          published: "on",
          price: "0",
        }),
      });
      assert.equal(res.headers.get("location"), "/login");
      assert.doesNotMatch(await get("/discover"), /Guest listing/);
    },
  );
  await t.test(
    "A paid draft can be published, paused and resumed without collecting payments",
    async () => {
      const draft = await send(
        "events/save",
        { ...event, publish: false },
        seller,
      );
      assert.equal(draft.state, "draft");
      const path = "/events/" + draft.id;
      assert.doesNotMatch(await get("/events"), /Community forum/);
      assert.match(await get("/dashboard", seller), /Review and publish/);
      assert.doesNotMatch(await get("/dashboard", other), /Community forum/);
      assert.match(await get(path + "/manage", seller), /Publish event/);
      await send(
        "events/manage",
        { id: draft.id, action: "publish" },
        other,
        404,
      );
      await send("events/manage", { id: draft.id, action: "publish" }, seller);
      assert.match(await get("/events?filter=week&q=forum"), /Community forum/);
      const page = await get(path);
      assert.match(page, /paid tickets paused/);
      assert.doesNotMatch(page, /Sign in to book/);
      const paid = (await props(path)).event.types[0];
      await send(
        "events/reserve",
        {
          key: randomUUID(),
          event: draft.id,
          type: paid.id,
          amount: 12500,
          names: ["A"],
        },
        other,
        503,
      );
      assert.equal((await props(path + "/manage", seller)).stats.sold, 0);
      await send("events/manage", { id: draft.id, action: "pause" }, seller);
      assert.doesNotMatch(await get("/events"), /Community forum/);
      await send("events/manage", { id: draft.id, action: "publish" }, seller);
      assert.match(await get(path + "/manage", seller), /Your event is public/);
    },
  );
  await t.test(
    "Direct publishing keeps free tickets bookable on a mixed event",
    async () => {
      const { id, state } = await send(
        "events/save",
        {
          ...event,
          title: "Open day",
          types: [...event.types, { name: "Community", price: 0, capacity: 4 }],
        },
        seller,
      );
      assert.equal(state, "published");
      const path = "/events/" + id;
      assert.match(await get("/events?filter=free"), /Open day/);
      assert.match(await get(path, other), /Reserve free tickets/);
      const free = (await props(path)).event.types.find((t) => !t.price);
      await send(
        "events/reserve",
        {
          key: randomUUID(),
          event: id,
          type: free.id,
          amount: 0,
          names: ["One guest"],
        },
        other,
      );
      const vendor = (await props("/dashboard", seller)).vendor;
      assert.equal(Number(vendor.events.find((e) => e.id === id).tickets), 1);
      assert.equal((await props("/dashboard", other)).vendor.events.length, 0);
      await post(
        "save",
        {
          price: "0",
          currency: "UGX",
          title: "My private work",
          body: "first draft",
        },
        seller,
      );
      assert.match(await get("/dashboard", seller), /My private work/);
      assert.doesNotMatch(await get("/dashboard", other), /My private work/);
    },
  );
  await t.test(
    "Only the requester and authorized reviewers see private support messages",
    async () => {
      const data = {
        action: "create",
        topic: "Premium",
        subject: "Promotion request",
        message: "Private vendor question",
      };
      await send("v1/support", { ...data, message: " " }, seller, 400);
      const { id } = await send("v1/support", data, seller);
      assert.match(await get("/support", seller), /Private vendor question/);
      assert.doesNotMatch(
        await get("/support", other),
        /Private vendor question/,
      );
      assert.equal(
        (await fetch(base + "/support?queue=1", { headers: { cookie: other } }))
          .status,
        404,
      );
      assert.match(
        await get("/support?queue=1", admin),
        /Private vendor question/,
      );
      const reply = { action: "reply", id, reply: "Private support answer" };
      await send("v1/support", reply, other, 403);
      await send("v1/support", reply, admin);
      await send("v1/support", reply, admin, 409);
      assert.match(await get("/support", seller), /Private support answer/);
      assert.doesNotMatch(
        await get("/support", other),
        /Private support answer/,
      );
      assert.doesNotMatch(
        await get("/support?queue=1", admin),
        /Private vendor question/,
      );
    },
  );
});

test("Vendor decisions, content reports, privacy and immediate suspension", async (t) => {
  const { dir, base, get, post, signIn, account } = await storefront(t, false);
  const customer = await signIn("signup", account()),
    seller = await signIn("login", account()),
    admin = await signIn("login", { email: "review@example.org" });
  const send = async (path, body, cookie, expected = 200) => {
    const r = await fetch(base + "/api/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    assert.equal(r.status, expected, JSON.stringify(data));
    return data;
  };
  const props = async (path, cookie) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const product = {
    title: "Test listing",
    body: "This is private",
    price: "0",
    category: "books",
    published: "on",
  };
  const time = (n) =>
    new Date(Date.now() + 3600000 * (n + 3)).toISOString().slice(0, 16);
  const event = {
    title: "Test seminar",
    organizer: "Makers",
    venue: "Kampala",
    description: "Workshop",
    contact: "hello@example.org",
    starts: time(24),
    ends: time(26),
    capacity: 5,
    types: [{ name: "Free", price: 0, capacity: 5 }],
    publish: true,
  };
  const blocked = async () => {
    await post("save", product, seller, 403);
    await post("connect", {}, seller, 403);
    await post("profile", { name: "Not a seller" }, seller, 403);
    for (const path of [
      "events/save",
      "events/manage",
      "v1/publish",
      "v1/visibility",
      "v1/premium",
    ])
      await send(path, { ...event, action: "subscribe" }, seller, 403);
  };
  await blocked();
  assert.match(await get("/account?apply=1", seller), /Submit for review/);
  await vendor(base, "", application, 401);
  await vendor(base, seller, { ...application, kind: "business" }, 400);
  await vendor(base, seller, { ...application, accept: false }, 400);
  const self = await vendor(base, admin, application);
  await vendor(base, admin, { ...decision, id: self.id }, 409);
  const denied = await vendor(base, seller, {
    ...application,
    state: "approved",
    member: "other",
  });
  await vendor(base, customer, { ...decision, id: denied.id }, 403);
  await vendor(base, seller, application, 409);
  await blocked();
  await vendor(base, admin, {
    action: "reject",
    id: denied.id,
    note: "Correct your name",
  });
  assert.match(await get("/account?apply=1", seller), /Correct your name/);
  const { id } = await vendor(base, seller, application);
  const review = { ...decision, id };
  await vendor(base, admin, { ...review, identity: false }, 400);
  await vendor(base, admin, { ...review, payout: false }, 400);
  await vendor(base, admin, review);
  await vendor(base, admin, review, 409);
  const owner = (await props("/account", seller)).user;
  assert.equal(owner.vendorApproved, true);
  assert.ok(
    (await props("/admin/vendors", admin)).queue.some((v) => v.id === id),
  );
  await post("save", product, seller);
  const listing = (await props("/products", seller)).rows[0].id;
  const live = await send("events/save", event, seller);
  const ticket = {
    action: "create",
    topic: "Products",
    subject: "Incorrect content",
    message: "Review this listing",
    vendor: "forged",
  };
  const report = "product-" + listing;
  assert.match(await get("/l/" + listing), /Report this product/);
  assert.match(await get("/events/" + live.id), /Report this event/);
  assert.match(
    await get("/support?report=" + report, customer),
    /Report a listing/,
  );
  await send(
    "v1/support",
    { ...ticket, report: "event-" + listing },
    customer,
    404,
  );
  await post("buy", { id: listing }, customer);
  const order = (await props("/library", customer)).rows[0].receipt;
  await send("v1/support", { ...ticket, report, order }, seller, 400);
  await send("v1/support", { ...ticket, report, order }, customer);
  await send("v1/support", { ...ticket, report: "event-" + live.id }, customer);
  const queue = (await props("/support?queue=1", admin)).rows;
  assert.equal(queue.length, 2);
  assert.equal(queue.find((r) => r.kind === "product").order_ref, order);
  for (const r of queue) {
    assert.equal(r.vendor, owner.id);
    assert.equal(r.publisher, owner.id);
  }
  await t.test(
    "Admin traces reports, sales and payouts and prevents vendors from bypassing listing holds",
    async () => {
      const db = new DatabaseSync(join(dir, "test.sqlite"));
      t.after(() => db.close());
      const adminProps = (path) => props("/admin" + path, admin);
      const overview = await adminProps("");
      assert.equal(overview.reports.length, 2);
      assert.equal(overview.metrics.support, 2);
      assert.equal(
        (await adminProps("/users?query=" + encodeURIComponent(owner.email)))
          .rows[0].id,
        owner.id,
      );
      assert.equal((await adminProps("/users?query=%25")).rows.length, 0);
      const profile = "/users/" + owner.id;
      assert.equal((await adminProps(profile + "/sales")).rows.length, 1);
      assert.equal((await adminProps(profile + "/purchases")).rows.length, 0);
      assert.equal(
        (
          await adminProps(
            "/users/" +
              (await props("/account", customer)).user.id +
              "/purchases",
          )
        ).rows[0].id,
        order,
      );
      assert.equal((await adminProps(profile)).item.stats.products, 1);
      for (const tab of ["products", "events", "purchases", "payouts"])
        await adminProps(profile + "/" + tab);
      assert.equal(
        (await adminProps("/purchases/" + order)).item.product,
        listing,
      );
      assert.equal(
        (await adminProps("/purchases?product=" + listing)).rows.length,
        1,
      );
      assert.equal((await adminProps("/sales")).totals.length, 0);
      const now = Date.now(),
        charge = randomUUID(),
        transfer = randomUUID();
      db.prepare(
        "INSERT INTO ak_orders(id,owner,product,browser,buyer_name,phone,network,tier,asset,stage,total,amount,mode,status,created,request_key) VALUES(?,?,?,'','A buyer','secret-phone','MTN','Book','','full',5000,5000,'disabled','paid',?,?)",
      ).run(charge, owner.id, listing, now, randomUUID());
      db.prepare(
        "INSERT INTO ak_transfers VALUES(?,?,?,'creator',4500,'secret-phone','MTN','held',?,?)",
      ).run(transfer, charge, owner.id, now, now);
      assert.equal((await adminProps("/sales?days=7")).totals[0].gross, 5000);
      assert.equal(
        (await adminProps("/purchases/" + charge)).item.transfers[0].id,
        transfer,
      );
      assert.equal(
        (await adminProps("/payouts?status=held")).rows[0].order_id,
        charge,
      );
      assert.doesNotMatch(
        await get("/admin/payouts/" + transfer, admin),
        /secret-phone/,
      );
      db.prepare("UPDATE ak_orders SET mode='sandbox' WHERE id=?").run(charge);
      assert.equal((await adminProps("/sales")).totals.length, 0);
      for (const [section, id, url] of [
        ["products", listing, "/l/" + listing],
        ["events", live.id, "/events/" + live.id],
      ]) {
        const path = "/" + section + "/" + id;
        assert.equal((await adminProps(path)).item.reports.length, 1);
        assert.equal(
          (await adminProps("/" + section + "?status=published")).rows[0].id,
          id,
        );
        assert.doesNotMatch(
          await get("/admin" + path, admin),
          /This is private/,
        );
        const body = {
          section,
          id,
          action: "block",
          reason: "Customer report received",
        };
        await send("v1/admin", body, seller, 403);
        await send("v1/admin", { ...body, reason: "" }, admin, 400);
        await send("v1/admin", { ...body, action: "note" }, admin);
        await send("v1/admin", body, admin);
        await send("v1/admin", body, admin, 409);
        assert.equal((await fetch(base + url)).status, 404);
        if (section === "products")
          await post("save", { ...product, id }, seller, 403);
        else {
          await send("events/manage", { id, action: "publish" }, seller, 403);
          await send("events/save", { ...event, id }, seller, 403);
        }
        assert.equal((await adminProps(path)).item.status, "blocked");
        await send("v1/admin", { ...body, action: "release" }, admin);
        assert.notEqual((await adminProps(path)).item.status, "published");
        if (section === "products")
          await post("save", { ...product, id }, seller);
        else await send("events/manage", { id, action: "publish" }, seller);
        await get(url);
      }
      assert.equal(
        (await adminProps("/activity?query=Customer%20report")).rows.length,
        6,
      );
    },
  );
  const reviewPath = "/admin/vendors?member=" + owner.id;
  assert.equal((await props(reviewPath, admin)).reports.length, 2);
  assert.doesNotMatch(
    await get("/support", customer),
    /CASE-ABC|Example Vendor|256771230001/,
  );
  assert.doesNotMatch(await get("/account", seller), /CASE-ABC/);
  await vendor(base, admin, {
    action: "suspend",
    id,
    note: "Review of reported content",
  });
  await blocked();
  await send(
    "v1/upload",
    { action: "begin", bytes: 10, kind: "pdf" },
    seller,
    403,
  );
  await post(
    "save",
    { ...product, published: "", saveDraft: "1" },
    seller,
    403,
  );
  await send("events/save", { ...event, publish: false }, seller, 403);
  const suspended = (await props("/account", seller)).user;
  assert.deepEqual(suspended.roles, ["customer"]);
  assert.doesNotMatch(await get("/events", seller), /href="\/events\/new"/);
  assert.doesNotMatch(await get("/wallet", seller), /Your listings/);
  assert.deepEqual((await props("/wallet", seller)).products, []);
  await get("/library", seller);
  await vendor(base, seller, application, 409);
  assert.equal((await fetch(base + "/l/" + listing)).status, 404);
  assert.equal((await fetch(base + "/events/" + live.id)).status, 404);
  assert.match(
    await get("/account?apply=1", seller),
    /Review of reported content/,
  );
  assert.match(await get(reviewPath, admin), /vendor-suspended/);
});

test("Configured superadmin overrides database and reviewer access for verified WorkOS accounts only", async (t) => {
  const { dir, base, signIn, get } = await storefront(
    t,
    true,
    false,
    "  GOOGLE@Example.org  ",
  );
  const old = await signIn("signup", { email: "old@example.org" });
  const reviewer = await signIn("signup", { email: "review@example.org" });
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  const status = async (cookie) =>
    (
      await fetch(base + "/admin/roles", {
        headers: { cookie },
        redirect: "manual",
      })
    ).status;
  assert.equal(
    (await fetch(base + "/admin", { headers: { cookie: reviewer } })).status,
    404,
  );
  db.prepare(
    "INSERT INTO ak_staff_access(member,identity_id,superadmin) SELECT id,workos_id,1 FROM members WHERE email=?",
  ).run("old@example.org");
  assert.equal(await status(old), 404);
  const owner = await signIn("google", { email: "google@example.org" });
  const props = async (path) =>
    JSON.parse(
      (await get(path, owner)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const { people, user } = await props("/admin/roles");
  assert.equal(people[0].id, user.id);
  assert.deepEqual(
    people.filter((p) => p.staff.includes("superadmin")).map((p) => p.id),
    [user.id],
  );
  assert.deepEqual((await props("/admin/users/" + user.id)).item.staff, [
    "superadmin",
  ]);
  const users = (await props("/admin/users")).rows;
  assert.deepEqual(
    users.filter((u) => u.superadmin).map((u) => u.id),
    [user.id],
  );
  const target = people.find((p) => p.email === "review@example.org");
  const grant = async (cookie, person, roles) =>
    (
      await fetch(base + "/api/v1/staff", {
        method: "POST",
        headers: { cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set",
          id: person.id,
          email: person.email,
          version: person.version,
          roles,
          reason: "Support coverage",
        }),
      })
    ).status;
  assert.equal(await grant(old, target, ["support"]), 403);
  assert.equal(await grant(owner, people[0], ["admin"]), 403);
  assert.equal(await grant(owner, target, ["support"]), 200);
  assert.match(await get("/admin", reviewer), /Support agent/);
  assert.equal(await status(reviewer), 404);
  assert.equal(
    db.prepare("SELECT actor FROM ak_staff_log WHERE target=?").get(target.id)
      .actor,
    user.id,
  );
  assert.equal(
    db
      .prepare("SELECT count(*) n FROM ak_staff_access WHERE member=?")
      .get(user.id).n,
    0,
  );
  db.prepare("UPDATE members SET workos_id='changed' WHERE id=?").run(user.id);
  assert.equal(await status(owner), 307);
});

test("A list cannot grant owner or legacy reviewer access", async (t) => {
  const { base, signIn } = await storefront(
    t,
    true,
    false,
    "review@example.org,other@example.org",
  );
  const cookie = await signIn("signup", { email: "review@example.org" });
  assert.equal(
    (await fetch(base + "/admin", { headers: { cookie } })).status,
    404,
  );
});

test("Superadmin delegates scoped tools, audits role changes and revokes active sessions", async (t) => {
  const { dir, base, signIn, get, post, account, legacy } = await storefront(t);
  const owner = await signIn("signup", account());
  const employee = await signIn("signup", { email: "review@example.org" });
  const other = await signIn("signup", account());
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  const props = async (path, cookie) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const status = async (path, cookie) =>
    (await fetch(base + path, { headers: { cookie }, redirect: "manual" }))
      .status;
  const api = async (body, cookie = owner, expected = 200, path = "staff") => {
    const res = await fetch(base + "/api/v1/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data));
    return data;
  };
  const root = (await props("/account", owner)).user;
  const target = (await props("/account", employee)).user;
  const find = { action: "find", email: target.email.toUpperCase() };
  await api(find, "", 401);
  await api(find, employee, 403);
  assert.equal(await status("/admin/roles", employee), 404);
  assert.equal(await status("/admin/roles", ""), 307);
  db.prepare(
    "INSERT INTO ak_staff_access(member,identity_id,superadmin) SELECT id,workos_id,1 FROM members WHERE id=?",
  ).run(root.id);
  assert.match(await get("/admin/roles", owner), /Manage user roles/);
  assert.doesNotMatch(
    await get("/account", owner),
    /href="\/admin|Manage user roles/,
  );
  assert.equal(await status("/admin/vendors", employee), 404);
  assert.equal((await api(find)).id, target.id);
  await api({ ...find, email: legacy.email }, owner, 404);
  const page = "/admin/roles?member=" + target.id;
  assert.equal((await props(page, owner)).selected.version, 0);
  const grant = {
    action: "set",
    id: target.id,
    email: target.email,
    version: 0,
    roles: ["support"],
    reason: "Handle customer questions",
  };
  await api(grant, other, 403);
  await api({ ...grant, id: root.id, email: root.email }, owner, 403);
  await api({ ...grant, reason: " " }, owner, 400);
  await api({ ...grant, email: root.email }, owner, 409);
  for (const role of ["superadmin", "vendor", "owner", "__proto__", "unknown"])
    await api({ ...grant, roles: [role] }, owner, 400);
  const changes = await Promise.all(
    [0, 1].map(async () =>
      fetch(base + "/api/v1/staff", {
        method: "POST",
        headers: { cookie: owner, "Content-Type": "application/json" },
        body: JSON.stringify(grant),
      }),
    ),
  );
  assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409]);
  assert.match(await get("/admin", employee), /Support agent/);
  assert.equal(await status("/admin", ""), 307);
  assert.equal(await status("/admin", other), 404);
  assert.match(await get("/admin", owner), /Admin navigation/);
  assert.match(await get("/admin", owner), /User roles/);
  assert.deepEqual((await props("/admin", employee)).metrics, { support: 0 });
  for (const section of [
    "users",
    "products",
    "events",
    "sales",
    "purchases",
    "payouts",
    "activity",
  ])
    assert.equal(await status("/admin/" + section, employee), 404);
  const terminate = {
    section: "users",
    id: target.id,
    action: "signout",
    reason: "Lost phone",
  };
  await api(terminate, employee, 403, "admin");
  await api({ ...terminate, id: root.id }, owner, 403, "admin");
  await api(
    { section: "events", action: "block", id: root.id, reason: "Forged" },
    employee,
    403,
    "admin",
  );
  await get("/support?queue=1", employee);
  for (const path of [
    "/admin/roles",
    "/admin/vendors",
    "/admin/categories",
    "/admin/packages",
    "/review",
  ])
    assert.equal(await status(path, employee), 404, path);
  await api({ action: "approve" }, employee, 403, "vendor");
  await api({}, employee, 403, "review");
  await api({}, employee, 403, "categories");
  await api({}, employee, 403, "packages");
  const ticket = await api(
    { action: "create", topic: "Other", subject: "Hi", message: "Question" },
    other,
    200,
    "support",
  );
  await api(
    { action: "reply", reply: "Help", id: ticket.id },
    employee,
    200,
    "support",
  );
  await api({ ...grant, version: 1, roles: ["vendors", "catalog"] });
  await get("/admin/vendors", employee);
  await get("/admin/categories", employee);
  await get("/admin/packages", employee);
  await get("/admin/settings", owner);
  assert.equal(await status("/admin/settings", employee), 404);
  await api(
    { required: false, previous: true },
    employee,
    403,
    "seller-settings",
  );
  assert.equal(await status("/support?queue=1", employee), 404);
  await api({ action: "reply" }, employee, 403, "support");
  const applicationId = (await vendor(base, employee, application)).id;
  await vendor(base, employee, { ...decision, id: applicationId }, 409);
  await api({ ...grant, version: 2, roles: ["payments"] });
  await get("/review", employee);
  await get("/admin/payouts", employee);
  assert.equal(await status("/admin/users", employee), 404);
  assert.equal(await status("/admin/vendors", employee), 404);
  await api({ ...grant, version: 3, roles: ["admin"] });
  await api({ ...grant, roles: ["admin"] }, employee, 403);
  assert.equal(await status("/admin/roles", employee), 404);
  await get("/support?queue=1", employee);
  await get("/admin/vendors", employee);
  await post("save", {}, employee, 403);
  await api({ ...terminate, id: root.id }, employee, 403, "admin");
  const otherUser = (await props("/account", other)).user;
  await api({ ...terminate, id: otherUser.id }, owner, 200, "admin");
  assert.equal(await status("/account", other), 307);
  await api({ ...grant, version: 4, roles: [], reason: "Staff duties ended" });
  assert.equal(await status("/review", employee), 404);
  assert.equal(await status("/admin/vendors", employee), 404);
  await api({ action: "reply" }, employee, 403, "support");
  const audit = (await props(page, owner)).history;
  assert.equal(audit.length, 5);
  assert.equal(audit[0].actor, root.email);
  assert.equal(audit[0].after_roles, "");
  assert.equal(audit[0].before_roles, "admin");
  assert.equal(audit[0].reason, "Staff duties ended");
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM ak_staff_access WHERE superadmin=1")
      .get().n,
    1,
  );
});

test("One account keeps buyer history, personal drafts, verification status and sales", async (t) => {
  const { base, get, signIn, account, post } = await storefront(t, false);
  const identity = account();
  const member = await signIn("signup", identity),
    other = await signIn("signup", account()),
    reviewer = await signIn("login", { email: "review@example.org" });
  const props = async (path, cookie = member) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const send = async (path, body, cookie = member, status = 200) => {
    const r = await fetch(base + "/api/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await r.json();
    assert.equal(r.status, status, path + JSON.stringify(data));
    return data;
  };
  const status = async (path, cookie = "") =>
    (await fetch(base + path, { headers: { cookie }, redirect: "manual" }))
      .status;
  const { user } = await props("/account");
  assert.deepEqual(user.roles, ["customer", "vendor"]);
  assert.equal(user.vendorStatus, "unverified");
  assert.equal(user.staff, undefined);
  assert.equal(await status("/admin", member), 404);
  const product = {
    title: "My private book",
    category: "books",
    price: "0",
    body: "Private pages",
    saveDraft: "1",
  };
  await post("save", { ...product, body: "" }, member);
  const id = (await props("/products")).rows[0].id;
  assert.equal(await status("/l/" + id), 404);
  assert.equal(await status("/products/" + id + "/edit", other), 404);
  await post("save", { ...product, id }, other, 403);
  await post(
    "save",
    { ...product, id, published: "on", vendorApproved: "1" },
    member,
    403,
  );
  const asset = (
    await send("v1/upload", {
      action: "begin",
      bytes: 1024,
      kind: "pdf",
      name: "sample.pdf",
    })
  ).asset;
  await send(
    "v1/upload",
    { action: "part", id: asset, part: 0, data: "xxx" },
    other,
    404,
  );
  await post(
    "save",
    { ...product, currency: "UGX", price: "25000", title: "Private UGX book" },
    member,
  );
  const time = (n) =>
    new Date(Date.now() + 3600000 * (n + 3)).toISOString().slice(0, 16);
  const event = {
    title: "My private event",
    organizer: "Authors",
    venue: "Kampala",
    description: "Book launch",
    contact: "info@example.org",
    starts: time(24),
    ends: time(26),
    capacity: 5,
    types: [{ name: "Free", price: 0, capacity: 5 }],
    publish: false,
  };
  const result = await send("events/save", event);
  const path = "/events/" + result.id;
  assert.equal(result.state, "draft");
  assert.equal(await status(path), 404);
  await get(path + "/edit", member);
  assert.equal(await status(path + "/edit", other), 404);
  await send(
    "events/save",
    { ...event, id: result.id, publish: true },
    member,
    403,
  );
  await send(
    "events/manage",
    { action: "publish", id: result.id },
    member,
    403,
  );
  const dashboard = await props("/dashboard");
  assert.equal(dashboard.drafts.products.length, 2);
  assert.equal(dashboard.drafts.events[0].id, result.id);
  assert.equal((await props("/dashboard", other)).drafts.products.length, 0);
  const pending = await vendor(base, member, application);
  assert.match(await get("/dashboard", member), /Verification in progress/);
  await post("save", { ...product, id, title: "Updated book" }, member);
  await send("events/save", { ...event, id: result.id }, member);
  await vendor(base, reviewer, { ...decision, id: pending.id });
  const signedIn = await signIn("login", identity);
  const approved = (await props("/dashboard", signedIn)).user;
  assert.equal(approved.id, user.id);
  assert.equal(approved.vendorApproved, true);
  await post(
    "save",
    { ...product, title: "Missing content", body: "", published: "on" },
    signedIn,
    400,
  );
  await post(
    "save",
    { ...product, id, published: "on", saveDraft: "" },
    signedIn,
  );
  await send("events/manage", { id: result.id, action: "publish" }, signedIn);
  await get(path);
  await post("buy", { id }, other);
  assert.equal((await props("/library", other)).rows[0].id, id);
  assert.equal((await props("/dashboard", other)).drafts.products.length, 0);
  assert.equal((await props("/dashboard", member)).rows[0].product, id);
  const buyerCheck = await vendor(base, other, {
    ...application,
    wallet: "0771230033",
  });
  await vendor(base, reviewer, { ...decision, id: buyerCheck.id });
  await post(
    "save",
    { ...product, title: "Second book", published: "on", saveDraft: "" },
    other,
  );
  const second = (await props("/products", other)).rows[0].id;
  await post("buy", { id: second }, member);
  assert.equal((await props("/library", signedIn)).rows[0].id, second);
  assert.deepEqual(
    (await props("/account", signedIn)).recent.map((r) => r.title),
    ["Second book"],
  );
  assert.equal((await props("/library", other)).rows[0].id, id);
});

test("Admin controls seller publishing and queued payouts without granting approval", async (t) => {
  const { base, dir, get, post, account, signIn, secret } = await storefront(t);
  const seller = await signIn("signup", account());
  const buyer = await signIn("signup", account());
  const admin = await signIn("login", { email: "review@example.org" });
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  const props = async (path, cookie) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const send = async (path, body, cookie, expected = 200) => {
    const res = await fetch(base + "/api/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, expected, JSON.stringify(data));
    return data;
  };
  const toggle = (required, cookie = admin, status = 200) =>
    send(
      "v1/seller-settings",
      { required, previous: !required },
      cookie,
      status,
    );
  const settings = "/admin/settings";
  assert.equal((await props(settings, admin)).initial, true);
  assert.equal(
    (await fetch(base + settings, { headers: { cookie: seller } })).status,
    404,
  );
  await toggle(false, "", 401);
  await toggle(false, seller, 403);
  await toggle("false", admin, 400);
  const product = {
    title: "Reading guide",
    body: "My book",
    price: "1000",
    category: "books",
    published: "on",
  };
  await post("save", product, seller, 403);
  await toggle(false);
  await toggle(false, admin, 409);
  assert.equal((await props(settings, admin)).initial, false);
  const { user } = await props("/account", seller);
  assert.equal(user.vendorApproved, false);
  assert.equal(user.canSell, true);
  assert.equal(user.vendorStatus, "unverified");
  assert.match(
    await get("/account?apply=1", seller),
    /Seller verification is optional/,
  );
  assert.doesNotMatch(await get("/account", seller), /Approved vendor/);
  assert.doesNotMatch(
    await get("/dashboard", seller),
    /Verify your details to publish/,
  );
  await post("save", product, seller);
  const listing = (await props("/products", seller)).rows[0].id;
  await post("buy", { id: listing }, buyer);
  const time = (h) =>
    new Date(Date.now() + h * 3600000).toISOString().slice(0, 16);
  const event = {
    title: "Book launch",
    organizer: "Authors",
    venue: "Kampala",
    description: "Reading",
    contact: "books@example.org",
    starts: time(27),
    ends: time(29),
    capacity: 5,
    types: [{ name: "Entry", price: 5000, capacity: 5 }],
    publish: true,
  };
  const live = await send("events/save", event, seller);
  assert.equal(live.state, "published");
  const charge = randomUUID();
  db.prepare(
    "INSERT INTO ak_wallets(member,handle,phone,network,display_name,created) VALUES(?,'books','256771230001','mtn','Test',?)",
  ).run(user.id, Date.now());
  db.prepare(
    "INSERT INTO ak_orders(id,owner,product,browser,buyer_name,phone,network,tier,asset,stage,total,amount,mode,status,created,request_key) VALUES(?,?,?,'','Buyer','256771230002','mtn','Book','','full',5000,5000,'local','paid',?,?)",
  ).run(charge, user.id, listing, Date.now(), randomUUID());
  db.prepare("INSERT INTO ak_licenses VALUES(?,?,0,?)").run(
    randomUUID(),
    charge,
    Date.now(),
  );
  db.prepare(
    "INSERT INTO ak_transfers VALUES(?,?,?,'creator',4500,'256771230001','mtn','queued',0,0)",
  ).run(randomUUID(), charge, user.id);
  const payout = async () => {
    const res = await fetch(base + "/api/v1/reconcile", {
      headers: { authorization: "Bearer " + secret },
    });
    assert.equal(res.status, 200);
    return db
      .prepare("SELECT status FROM ak_transfers WHERE order_id=?")
      .get(charge).status;
  };
  const paidReady = async () =>
    (await props("/events/" + live.id, buyer)).event.paidReady;
  assert.equal(await paidReady(), true);
  await toggle(true);
  assert.equal(await paidReady(), false);
  assert.equal((await props("/account", seller)).user.canSell, false);
  await post("save", product, seller, 403);
  await post("buy", { id: listing }, buyer, 403);
  await send("events/save", event, seller, 403);
  assert.equal(await payout(), "queued");
  await toggle(false);
  db.prepare("UPDATE ak_wallets SET suspended=1 WHERE member=?").run(user.id);
  assert.equal(await payout(), "queued");
  db.prepare("UPDATE ak_wallets SET suspended=0 WHERE member=?").run(user.id);
  assert.equal(await payout(), "paid");
  assert.equal(
    db
      .prepare(
        "SELECT count(*) AS n FROM ak_reviews WHERE action='seller-verification' AND reviewer=?",
      )
      .get((await props("/account", admin)).user.id).n,
    3,
  );
  const { id } = await vendor(base, seller, application);
  await vendor(base, admin, { ...decision, id });
  await vendor(base, admin, {
    action: "suspend",
    id,
    note: "Paused for review",
  });
  assert.equal((await props("/account", seller)).user.canSell, false);
  await post("save", product, seller, 403);
  await send("events/save", event, seller, 403);
});

test("Each dashboard has its own navigation and highlights the current page", async (t) => {
  const { base, signIn, get, account } = await storefront(t);
  const seller = await signIn("signup", account());
  const admin = await signIn("login", { email: "review@example.org" });
  async function sidebar(path, cookie, area) {
    const html = await get(path, cookie);
    const docks = [
      ...html.matchAll(/<nav class="ak-dock"[^>]*>([\s\S]*?)<\/nav>/g),
    ];
    assert.equal(docks.length, 1, path);
    const tabs = [...docks[0][1].matchAll(/<a ([^>]+)>/g)].map((m) => m[1]);
    assert.deepEqual(
      tabs.map((tab) => tab.match(/href="([^"]+)"/)[1]),
      ["/", "/discover", "/events", "/vault", "/saved"],
      path,
    );
    const selected = {
      "/events/tickets": "/events",
      "/library": "/vault",
      "/vault": "/vault",
      "/saved": "/saved",
    }[path];
    assert.deepEqual(
      tabs
        .filter((tab) => tab.includes('aria-current="page"'))
        .map((tab) => tab.match(/href="([^"]+)"/)[1]),
      selected ? [selected] : [],
      path,
    );
    const menus = [
      ...html.matchAll(
        /<nav aria-label="(Customer|Vendor|Admin) navigation">([\s\S]*?)<\/nav>/g,
      ),
    ];
    assert.deepEqual(
      menus.map((m) => m[1]),
      [area, area],
      path,
    );
    const nav = menus[0][2];
    assert.equal(nav, menus[1][2], "Mobile and desktop links must match");
    const current = [...nav.matchAll(/<a [^>]*aria-current="page"[^>]*>/g)];
    assert.equal(current.length, 1, path);
    assert.ok(current[0][0].includes('href="' + path + '"'), path);
    return [...nav.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  }
  async function checkLinks(start, cookie, area) {
    const links = await sidebar(start, cookie, area);
    assert.equal(links.length, new Set(links).size);
    for (const path of links) {
      if (path !== start) await sidebar(path, cookie, area);
    }
    return links;
  }
  const customer = await checkLinks("/account", admin, "Customer");
  assert.ok(
    customer.includes("/events/tickets") && customer.includes("/library"),
  );
  assert.ok(
    !customer.some(
      (link) =>
        link.startsWith("/admin") ||
        ["/products", "/dashboard", "/support?queue=1"].includes(link),
    ),
  );
  const draft = await checkLinks("/dashboard", seller, "Vendor");
  assert.ok(draft.includes("/account?apply=1") && !draft.includes("/payouts"));
  await approveVendor(base, signIn, seller);
  const vendor = await checkLinks("/dashboard", seller, "Vendor");
  assert.ok(vendor.includes("/events/manage") && vendor.includes("/payouts"));
  assert.ok(
    !vendor.some((link) =>
      ["/admin", "/events/tickets", "/library"].includes(link),
    ),
  );
  const staff = await checkLinks("/admin", admin, "Admin");
  assert.ok(
    staff.includes("/admin/settings") && staff.includes("/support?queue=1"),
  );
  assert.ok(
    !staff.some((link) =>
      ["/admin/roles", "/dashboard", "/library"].includes(link),
    ),
  );
});

test("Google recovery, private profile drafts, reviewer photos and reversible seller holds", async (t) => {
  const { base, get, signIn, account, post } = await storefront(t, false);
  const identity = { email: "google@example.org" };
  const seller = await signIn("google", identity);
  const admin = await signIn("login", { email: "review@example.org" });
  const buyer = await signIn("signup", account());
  const props = async (path, cookie) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const send = async (path, body, cookie, status = 200) => {
    const r = await fetch(base + "/api/v1/" + path, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await r.json();
    assert.equal(r.status, status, JSON.stringify(result));
    return result;
  };
  const { user } = await props("/account", seller);
  assert.equal(
    (await props("/account", await signIn("login", identity))).user.id,
    user.id,
  );
  assert.match(await get("/settings/password", seller), /Email me a link/);
  await send("password-link", {}, "", 401);
  assert.deepEqual(
    await send("password-link", { email: "attacker@example.org" }, seller),
    { ok: true },
  );
  await send("password-link", {}, seller, 429);
  await send("seller-settings", { required: false, previous: true }, admin);
  const hold = { action: "holdVendor", id: user.id, note: "Review request" };
  const review = "/admin/vendors?member=" + user.id;
  const url = "/account?apply=1";
  await vendor(base, buyer, hold, 403);
  await vendor(
    base,
    admin,
    { ...hold, id: (await props("/account", admin)).user.id },
    409,
  );
  await vendor(base, admin, hold);
  assert.equal((await props("/account", seller)).user.canSell, false);
  assert.match(await get(url, seller), /payouts are paused/);
  await vendor(base, seller, { action: "saveProfile" }, 403);
  await vendor(base, admin, hold, 409);
  await vendor(base, admin, { ...hold, action: "releaseVendor" });
  assert.equal((await props("/account", seller)).user.canSell, true);
  const jpeg =
    "data:image/jpeg;base64," +
    (
      await sharp({
        create: { width: 110, height: 96, channels: 3, background: "navy" },
      })
        .jpeg()
        .toBuffer()
    ).toString("base64");
  const draft = {
    action: "saveProfile",
    name: "Private User",
    birthDate: "1995-05-12",
    document: jpeg,
    gender: "Optional",
  };
  await vendor(base, seller, { ...draft, birthDate: "2021-02-29" }, 400);
  await vendor(
    base,
    seller,
    { ...draft, document: "data:image/jpeg;base64,abcd" },
    400,
  );
  await vendor(base, seller, draft);
  await vendor(base, seller, draft, 409);
  assert.equal((await props(url, seller)).profile.details.name, draft.name);
  assert.equal((await props(url, buyer)).profile, null);
  assert.equal((await props(review, admin)).profile, null);
  assert.ok(
    (await props("/admin/vendors", admin)).queue.some(
      (v) => v.member === user.id && v.state === "incomplete",
    ),
  );
  assert.doesNotMatch(await get("/dashboard", seller), /Private User/);
  assert.match(await get("/dashboard", seller), /Complete your seller profile/);
  const photo = (cookie, path = "") =>
    fetch(base + "/api/vendor-photo?kind=document" + path, {
      headers: { cookie },
    });
  assert.equal((await photo(buyer)).status, 404);
  assert.equal((await photo(admin, "&application=" + user.id)).status, 404);
  const image = await photo(seller);
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.match(image.headers.get("cache-control"), /no-store/);
  await vendor(base, seller, {
    ...draft,
    version: 1,
    document: "",
    removeDocument: true,
  });
  assert.equal((await photo(seller)).status, 404);
  const complete = {
    ...application,
    version: 2,
    action: "completeProfile",
    birthDate: draft.birthDate,
    idType: "Passport",
  };
  await vendor(base, seller, complete, 400);
  const { id } = await vendor(base, seller, {
    ...complete,
    document: jpeg,
    portrait: jpeg,
  });
  await vendor(base, seller, { ...draft, version: 3 }, 409);
  assert.match(await get(url, seller), /Profile complete/);
  assert.doesNotMatch(
    await get("/dashboard", seller),
    /Complete your seller profile/,
  );
  const submitted = await props(review, admin);
  assert.equal(submitted.profile.details.idType, "Passport");
  assert.equal((await photo(admin, "&application=" + id)).status, 200);
  assert.equal((await photo(buyer, "&application=" + id)).status, 404);
  assert.equal((await props(url, seller)).user.vendorApproved, false);
  await vendor(base, admin, { ...decision, id });
  assert.equal((await photo(admin, "&application=" + id)).status, 404);
  assert.equal((await photo(seller)).status, 404);
  assert.equal((await props(url, seller)).user.vendorApproved, true);
  const product = {
    title: "Reading guide",
    body: "My book",
    price: "1000",
    category: "books",
    published: "on",
  };
  await post("save", product, seller);
  const listing = (await props("/products", seller)).rows[0].id;
  await vendor(base, admin, hold);
  assert.equal((await props(review, admin)).held, true);
  assert.equal((await fetch(base + "/creator/" + user.id)).status, 404);
  await post("save", product, seller, 403);
  assert.equal((await fetch(base + "/l/" + listing)).status, 404);
  await vendor(base, admin, { ...hold, action: "releaseVendor" });
  assert.equal((await props(url, seller)).user.vendorApproved, true);
  assert.equal((await fetch(base + "/l/" + listing)).status, 404);
});

test("Seller review and learning keep working during the private profile rollout", async (t) => {
  const { base, dir, signIn, get, account } = await storefront(t, false);
  const seller = await signIn("signup", account());
  const admin = await signIn("login", { email: "review@example.org" });
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  db.exec(
    "ALTER TABLE ak_vendor_profiles RENAME TO staged_vendor_profiles; ALTER TABLE ak_learner_profiles RENAME TO staged_learner_profiles;",
  );
  const form = await get("/account?apply=1", seller);
  assert.doesNotMatch(form, /Private identity photos|Save and finish later/);
  assert.match(form, /Submit for review/);
  await vendor(base, seller, { action: "saveProfile" }, 503);
  const { id } = await vendor(base, seller, application);
  assert.match(await get("/admin/vendors", admin), /Example Vendor/);
  const { member } = db
    .prepare("SELECT member FROM ak_vendor_applications WHERE id=?")
    .get(id);
  assert.match(
    await get("/admin/vendors?member=" + member, admin),
    /Approve vendor/,
  );
  await vendor(base, admin, { ...decision, id });
  assert.match(await get("/account?apply=1", seller), /Approved vendor/);
  assert.doesNotMatch(
    await get("/scholar/learning", seller),
    /My learner profile/,
  );
  const res = await fetch(base + "/api/scholar/course", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: seller },
    body: JSON.stringify({ action: "profile", name: "Example User" }),
  });
  assert.equal(res.status, 503);
  db.exec(
    "ALTER TABLE staged_vendor_profiles RENAME TO ak_vendor_profiles; ALTER TABLE staged_learner_profiles RENAME TO ak_learner_profiles;",
  );
  assert.match(await get("/scholar/learning", seller), /My learner profile/);
  assert.match(await get("/account?apply=1", admin), /Save and finish later/);
});

test("Product owners and administrators can remove and restore listings without revoking purchases", async (t) => {
  const { dir, base, get, post, signIn, account } = await storefront(t);
  const seller = await signIn("signup", account());
  const buyer = await signIn("signup", account());
  const reviewerAccount = account();
  const reviewer = await signIn("signup", reviewerAccount);
  const admin = await signIn("login", { email: "review@example.org" });
  const db = new DatabaseSync(join(dir, "test.sqlite"));
  t.after(() => db.close());
  db.prepare(
    "INSERT INTO ak_staff_access(member,identity_id,vendors) SELECT id,workos_id,1 FROM members WHERE email=?",
  ).run(reviewerAccount.email);
  const props = async (path, cookie = seller) =>
    JSON.parse(
      (await get(path, cookie)).match(
        /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s,
      )[1],
    ).props.pageProps;
  const send = async (route, body, cookie, expected = 200) => {
    const r = await fetch(base + "/api/v1/" + route, {
      method: "POST",
      headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.equal(r.status, expected, route + ":" + (await r.text()));
  };
  const book = {
    title: "Plant guide",
    category: "books",
    price: "10.00",
    currency: "USD",
    body: "Private instructions",
  };
  await post("save", { ...book, saveDraft: "1" }, seller);
  const { id } = (await props("/products")).rows[0];
  const manage = (action, cookie = seller, status) =>
    send("manage-product", { id, action, admin: true }, cookie, status);
  const moderate = (action, cookie = admin, status, reason = "Check listing") =>
    send("admin", { id, section: "products", action, reason }, cookie, status);
  const hidden = async () => {
    assert.equal((await fetch(base + "/l/" + id)).status, 404);
    assert.equal(
      (
        await fetch(base + "/products/" + id + "/edit", {
          headers: { cookie: seller },
        })
      ).status,
      404,
    );
    assert.equal((await props("/products")).rows.length, 0);
    assert.equal(
      (await props("/products?status=deleted", buyer)).rows.length,
      0,
    );
    assert.equal((await props("/products?status=deleted")).rows[0].id, id);
  };
  await manage("delete", "", 401);
  await manage("delete", buyer, 404);
  await manage("delete");
  await hidden();
  assert.equal((await props("/dashboard")).drafts.products.length, 0);
  await manage("delete", seller, 409);
  await manage("restore");
  db.exec("INSERT INTO ak_runtime VALUES('seller-verification','optional')");
  const publish = () => post("save", { ...book, id, published: "on" }, seller);
  await publish();
  await post("buy", { id }, buyer);
  await manage("unpublish");
  assert.equal((await props("/products")).rows[0].published, 0);
  await publish();
  await moderate("delete", seller, 403);
  await moderate("delete", reviewer, 403);
  await moderate("delete", admin, 400, "");
  await moderate("unpublish");
  assert.equal((await props("/products")).rows[0].published, 0);
  await publish();
  await moderate("block");
  await manage("delete", seller, 403);
  await moderate("delete");
  await hidden();
  assert.equal((await props("/admin/products", admin)).rows.length, 0);
  assert.equal(
    (await props("/admin/products?status=deleted", admin)).rows[0].id,
    id,
  );
  await manage("restore", seller, 403);
  await post("save", { ...book, id, published: "on" }, seller, 403);
  assert.match(await get("/library", buyer), /Plant guide/);
  assert.match(await get("/dashboard/sales", seller), /Plant guide/);
  await moderate("restore");
  assert.equal((await props("/products")).rows[0].blocked, 1);
  await post("save", { ...book, id, published: "on" }, seller, 403);
  await moderate("release");
  assert.equal((await fetch(base + "/l/" + id)).status, 404);
  await publish();
  await manage("delete");
  await post("save", { ...book, id, published: "on" }, seller, 403);
  await hidden();
  await manage("restore");
  assert.equal((await props("/products")).rows[0].published, 0);
  assert.equal(
    db
      .prepare(
        "SELECT count(*) n FROM ak_listing_history WHERE product=? AND action='delete'",
      )
      .get(id).n,
    3,
  );
  assert.equal(
    db
      .prepare(
        "SELECT reason FROM ak_reviews WHERE subject=? AND action='delete'",
      )
      .get("products:" + id).reason,
    "Check listing",
  );
});
