import { normalize, promos } from "../lib/commerce.mjs";
export function Promo({ code, setCode }) {
  const key = normalize(code),
    valid = Object.hasOwn(promos, key);
  return (
    <label>
      Promo code
      <input
        name="code"
        value={code}
        placeholder="Optional"
        autoCapitalize="characters"
        maxLength={40}
        onChange={(e) => setCode(e.target.value)}
      />
      {key && (
        <small role="status">
          {valid ? promos[key] + "% off" : "Unknown promo code"}
        </small>
      )}
    </label>
  );
}
export function Trust({ item }) {
  return (
    <>
      {(item.kyc === "verified" || (!item.kyc && !!item.verified)) && (
        <strong className="ak-badge">✓ Verified</strong>
      )}
      {item.kyc === "verified" && !!item.kacita && (
        <strong className="ak-badge">KACITA</strong>
      )}
    </>
  );
}
