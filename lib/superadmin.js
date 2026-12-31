// Server only. A non-empty setting replaces the legacy database owner, even
// when malformed. Never interpret a list or a wildcard as an owner.
export function ownerEmail() {
  const value = process.env.AKIBA_SUPERADMIN_EMAIL?.trim().toLowerCase();
  if (!value) return "";
  return value.length <= 254 &&
    /^[^\s@,;*]+@[^\s@,;*]+\.[^\s@,;*]+$/.test(value)
    ? value
    : null;
}

// Call only on verified member records. WorkOS sign-in stores lowercase email.
export function effectiveAccess(row) {
  const email = ownerEmail();
  if (email === "") return row;
  return { ...row, superadmin: Number(!!email && row.email === email) };
}
