import { X509Certificate } from "node:crypto";
import { createSecureContext } from "node:tls";
import test from "node:test";
import assert from "node:assert/strict";
import { databaseUrl, postgresOptions } from "../lib/database-config.mjs";
import { createClient as browser } from "../utils/supabase/client.mjs";
import { createClient as server } from "../utils/supabase/server.mjs";
import { collectionError, phoneNumber } from "../lib/uganda.js";
import {
  collectionMethods,
  kaCyberConfig,
  hostedCheckout,
  paymentMode,
} from "../lib/ak-config.js";

test("Only private database settings select PostgreSQL", () => {
  const env = { NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co" };
  assert.equal(databaseUrl(env), "");
  env.POSTGRES_URL = " pooler ";
  assert.equal(databaseUrl(env), "pooler");
  env.DATABASE_URL = "existing";
  assert.equal(databaseUrl(env), "existing");
  env.SUPABASE_DB_URL = "primary";
  assert.equal(databaseUrl(env), "primary");
  env.SUPABASE_DB_URL = " ";
  assert.equal(databaseUrl(env), "existing");
});

test("A Marketplace database disables the local payment simulator", () => {
  const saved = process.env;
  try {
    process.env = { AKIBA_SIMULATOR: "1" };
    assert.equal(paymentMode(), "local");
    process.env.POSTGRES_URL = "postgres://localhost/db";
    assert.equal(paymentMode(), "disabled");
  } finally {
    process.env = saved;
  }
});

test("Direct MoMo validates Uganda prefixes and whole UGX limits", () => {
  for (const prefix of ["76", "77", "78", "70", "74", "75"]) {
    const method = Number(prefix) >= 76 ? "mtn" : "airtel";
    const phone = phoneNumber("+256 " + prefix + "1234567");
    for (const amount of [500, 5000000])
      assert.equal(collectionError(method, phone, amount, "Test Reader"), "");
    for (const amount of [499, 5000001, 500.1, "1500"])
      assert.ok(collectionError(method, phone, amount, "Test Reader"));
  }
});
test("KaCyberPay takes priority and incomplete or mixed environments fail closed", () => {
  const saved = process.env;
  try {
    process.env = { PAWAPAY_TOKEN: "fixture", KACYBER_APP_ID: "app" };
    assert.equal(paymentMode(), "disabled");
    Object.assign(process.env, {
      KACYBER_API_KEY: "kcy_test_fixture",
      KACYBER_CALLBACK_SECRET: "fixture",
    });
    assert.equal(paymentMode(), "sandbox");
    assert.equal(hostedCheckout(), true);
    process.env.VERCEL_ENV = "production";
    assert.equal(paymentMode(), "disabled");
    assert.deepEqual(collectionMethods(), []);
    assert.match(kaCyberConfig().issues.join(" "), /Production requires/);
    process.env.APP_URL = "https://akiba.example.org";
    process.env.KACYBER_ENV = "live";
    assert.equal(paymentMode(), "disabled");
    process.env.KACYBER_API_KEY = "kcy_live_fixture";
    assert.equal(paymentMode(), "live");
    assert.deepEqual(collectionMethods(), []);
    process.env.KACYBER_DIRECT_METHODS = "momo";
    assert.deepEqual(collectionMethods(), ["mtn", "airtel"]);
    process.env.KACYBER_DIRECT_METHODS = "card";
    assert.deepEqual(collectionMethods(), ["card"]);
    process.env.APP_URL = "http://localhost:3000";
    assert.equal(paymentMode(), "disabled");
  } finally {
    process.env = saved;
  }
});

test("Pooler URL is matched to the project and cannot override TLS", () => {
  const env = {
    POSTGRES_URL:
      "postgres://postgres.example:fake@aws-0-eu-central-1.pooler.supabase.com:6543/postgres?sslmode=require&ssl=false&application_name=akiba",
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  };
  const { connectionString, ssl } = postgresOptions(env);
  assert.equal(ssl.rejectUnauthorized, true);
  assert.equal(new URL(connectionString).search, "?application_name=akiba");
  env.NEXT_PUBLIC_SUPABASE_URL = "https://different.supabase.co";
  assert.throws(() => postgresOptions(env), /different projects/);
  assert.throws(
    () => postgresOptions({ POSTGRES_URL: "invalid" }),
    /PostgreSQL/,
  );
});

test("Public helpers use only the publishable key with no shared server session", async () => {
  const saved = process.env;
  try {
    process.env = {
      ...saved,
      NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    };
    const instance = server();
    assert.notEqual(instance, server());
    for (const client of [instance, browser()]) {
      assert.equal((await client.auth.getSession()).data.session, null);
      const url = client.storage.from("test").getPublicUrl("a").data.publicUrl;
      assert.equal(new URL(url).origin, process.env.NEXT_PUBLIC_SUPABASE_URL);
    }
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_secret_invalid";
    assert.throws(browser, /publishable key/);
    assert.throws(server, /publishable key/);
  } finally {
    process.env = saved;
  }
});

test("Supabase hosts trust the official production CA and still verify TLS", () => {
  for (const host of [
    "aws-1-eu-central-1.pooler.supabase.com:6543",
    "db.example.supabase.co:5432",
  ]) {
    const { ssl } = postgresOptions({
      POSTGRES_URL:
        "postgres://postgres.example:fake@" +
        host +
        "/postgres?sslmode=no-verify",
    });
    assert.equal(ssl.rejectUnauthorized, true);
    assert.equal(ssl.checkServerIdentity, undefined);
    assert.ok(Array.isArray(ssl.ca));
    const root = new X509Certificate(ssl.ca.at(-1));
    assert.equal(root.ca, true);
    assert.equal(
      root.fingerprint256,
      "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
    );
    assert.ok(root.verify(root.publicKey));
    assert.ok(ssl.ca.length > 1);
    assert.doesNotThrow(() => createSecureContext({ ca: ssl.ca }));
  }
});

test("Trust changes are scoped to Supabase and respect the explicit CA", () => {
  for (const host of [
    "localhost",
    "db.example.supabase.co.invalid",
    "aws-1.pooler.supabase.com.invalid",
  ]) {
    const { ssl } = postgresOptions({
      POSTGRES_URL: "postgres://postgres:fake@" + host + "/postgres",
    });
    assert.equal(ssl.ca, undefined);
    assert.equal(ssl.rejectUnauthorized, true);
  }
  const env = {
    POSTGRES_URL:
      "postgres://postgres.example:fake@aws-1-eu-central-1.pooler.supabase.com:6543/postgres",
    SUPABASE_CA_CERT: "first\\nsecond",
  };
  assert.equal(postgresOptions(env).ssl.ca, "first\nsecond");
  assert.throws(
    () =>
      postgresOptions({
        POSTGRES_URL: env.POSTGRES_URL + "?host=other.example",
      }),
    /host/,
  );
});
