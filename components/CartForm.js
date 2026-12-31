import { useRef, useState, useEffect } from "react";

// Keep validation errors and entered details together, with a native POST fallback.
export default function CartForm({
  action,
  fields = {},
  children,
  className,
  onSubmit,
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  useEffect(() => {
    function restore(event) {
      if (event.persisted) {
        lock.current = false;
        setBusy(false);
      }
    }
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    const form = event.currentTarget;
    setError("");
    setBusy(true);
    try {
      const response = await fetch(form.action, {
        method: "POST",
        headers: { "X-Akiba-Cart": "1" },
        body: new URLSearchParams(new FormData(form)),
      });
      const result = await response.json();
      if (!response.ok || !result.destination) {
        setError(result.error || "Please review your cart and try again.");
      } else {
        location.assign(result.destination);
        return;
      }
    } catch {
      setError(
        "We couldn’t confirm that update. Refresh your cart before trying again.",
      );
    }
    lock.current = false;
    setBusy(false);
  }
  return (
    <form
      method="post"
      action={action ? "/api/" + action : undefined}
      onSubmit={onSubmit || submit}
      className={className}
      aria-busy={busy}
    >
      {Object.entries(fields).map(([key, value]) => (
        <input type="hidden" name={key} value={value || ""} key={key} />
      ))}
      {children}
      {error && (
        <div className="buy-error" role="alert">
          {error}
        </div>
      )}
    </form>
  );
}
