const aliases = {
  "/users/sign_in": "/login",
  "/oauth/login": "/login",
  "/users/sign_up": "/signup",
  "/product/:id": "/l/:id",
  "/product/:id/:code": "/l/:id/:code",
  "/products/:id/:code((?!edit$)[^/]+)": "/l/:id/:code",
  "/analytics": "/dashboard/sales",
  "/audience": "/dashboard/audience",
  "/posts": "/emails",
  "/purchases": "/library",
  "/agent": "/mcp",
  "/settings/profile": "/profile",
  "/settings/profiles": "/settings",
  "/careers/:slug*": "/about",
  "/gumclaw": "/about",
  "/jobs": "/about",
  "/:legacy(embed|button|overlay|modal)": "/widgets",
};
export default {
  transpilePackages: ["@openuidev/react-ui"],
  outputFileTracingRoot: process.cwd(),
  outputFileTracingIncludes: {
    "/**": ["./supabase/migrations/*.sql", "./data/help/*.html"],
  },
  devIndicators: false,
  agentRules: false,
  experimental: { cpus: 2, agentUpgrade: false },
  serverExternalPackages: [
    "stripe",
    "pg",
    "@workos-inc/node",
    "pdf-lib",
    "unpdf",
    "@napi-rs/canvas",
    "sharp",
    "music-metadata",
  ],
  async redirects() {
    return Object.entries(aliases).map(([source, destination]) => ({
      source,
      destination,
      statusCode: 301,
    }));
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/@:handle/:slug",
          destination: "/store?view=product&handle=:handle&slug=:slug",
        },
        {
          source: "/:view(wallet|vault|create|review)",
          destination: "/store?view=:view",
        },
        { source: "/", destination: "/store?view=home" },
        { source: "/preview/:id", destination: "/store?view=preview&id=:id" },
        { source: "/saved", destination: "/store?view=saved" },
        {
          source: "/:client(muse|claude|chatgpt|cursor|antigravity)/v1/mcp",
          destination: "/api/mcp",
        },
        {
          source: "/:client(muse|claude|chatgpt|cursor|antigravity)",
          destination: "/mcp",
        },
        { source: "/login", destination: "/api/auth/login" },
        { source: "/signup", destination: "/api/auth/signup" },
        { source: "/cart_items_count", destination: "/api/count" },
        { source: "/cart_items_count.json", destination: "/api/count" },
        {
          source: "/products/:id((?!new$|search$)[^/]+)",
          destination: "/api/productAlias?id=:id",
        },
        {
          source: "/users/forgot_password/new",
          destination: "/api/auth/login",
        },
        {
          source:
            "/:view(discover|dashboard|library|products|sales|checkout|customers|payouts|affiliates|collaborators|followers|emails|workflows|wishlists|settings|profile|charge|widgets)",
          destination: "/store?view=:view",
        },
        { source: "/products/new", destination: "/store?view=edit&id=new" },
        {
          source: "/products/:id/edit/:tab*",
          destination: "/store?view=edit&id=:id",
        },
        { source: "/l/:id", destination: "/store?view=product&id=:id" },
        {
          source: "/l/:id/:code",
          destination: "/store?view=product&id=:id&code=:code",
        },
        {
          source: "/library/purchase/:id",
          destination: "/store?view=library&id=:id",
        },
        { source: "/creator/:id", destination: "/store?view=creator&id=:id" },
        {
          source: "/dashboard/:view(sales|churn|audience|piracy_reports)",
          destination: "/store?view=:view",
        },
        { source: "/payouts/taxes", destination: "/store?view=taxes" },
        {
          source:
            "/settings/:view(password|team|advanced|social_connections|payments)",
          destination: "/store?view=:view",
        },
        {
          source: "/checkout/:view(discounts|upsells)",
          destination: "/store?view=:view",
        },
      ],
    };
  },
};
