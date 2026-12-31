import { query } from "./db";
import { hostedCheckout, paymentMode } from "./ak-config";
import { productSellerSql } from "./seller-policy";

// Reading a listing must never bind a database to a payment environment.
// The write path still enforces checkMode() and repeats seller checks.
export async function productCheckout(owner, product, run = query) {
  const mode = paymentMode();
  if (mode === "disabled") return "platform";
  const hosted = hostedCheckout();
  const [state] = await run(
    `SELECT
       (SELECT setting FROM ak_runtime WHERE name='mode') AS binding,
       EXISTS(SELECT 1 FROM ak_wallets WHERE member=$1) AS linked,
       EXISTS(SELECT 1 FROM ak_runtime WHERE name=$2) AS held,
       $1 IN (${productSellerSql(hosted)}) AS eligible`,
    owner,
    "hold:products:" + product,
  );
  if (state.binding && state.binding !== mode) return "platform";
  if (state.held) return "restricted";
  if (!hosted && !state.linked) return "wallet";
  if (!state.eligible) return "restricted";
  if (mode !== "live") return "test";
  return hosted && !state.linked ? "payout_pending" : "ready";
}
