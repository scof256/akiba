import { createHmac, timingSafeEqual } from "node:crypto";
export function signed(bytes, signature, secret) {
  if (
    !secret ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/i.test(signature)
  )
    return false;
  return timingSafeEqual(
    createHmac("sha256", secret).update(bytes).digest(),
    Buffer.from(signature, "hex"),
  );
}
