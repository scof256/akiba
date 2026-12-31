const form = document.querySelector("form"),
  password = document.querySelector("input"),
  notice = document.querySelector("#status"),
  list = document.querySelector("section"),
  save = document.querySelector("#save");
const order = new URLSearchParams(location.search).get("order");
const enc = new TextEncoder();
const ready = new Promise((resolve, reject) => {
  const open = indexedDB.open("akiba-offline", 1);
  open.onupgradeneeded = () =>
    open.result.createObjectStore("files", { keyPath: "id" });
  open.onsuccess = () => resolve(open.result);
  open.onerror = () => reject(open.error);
});
async function store(method, value) {
  const db = await ready;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "files",
      method === "getAll" ? "readonly" : "readwrite",
    );
    const request = tx.objectStore("files")[method](value);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
async function key(salt) {
  const source = await crypto.subtle.importKey(
    "raw",
    enc.encode(password.value),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
const cipher = (row) => ({
  name: "AES-GCM",
  iv: row.iv,
  additionalData: enc.encode(row.id + "|" + row.until),
});
async function add() {
  if (!navigator.serviceWorker?.controller) await navigator.serviceWorker.ready;
  const response = await fetch("/api/v1/file?id=" + order, {
    cache: "no-store",
  });
  if (!response.ok) throw Error();
  const disposition = response.headers.get("content-disposition");
  const encoded = disposition.match(/; filename\*=UTF-8''([^;]+)$/i);
  const name = encoded
    ? decodeURIComponent(encoded[1])
    : disposition.match(/filename="([^"]+)"/)[1];
  const row = {
    id: order,
    salt: crypto.getRandomValues(new Uint8Array(16)),
    iv: crypto.getRandomValues(new Uint8Array(12)),
    until: Date.now() + 30 * 86400000,
  };
  const payload = await new Blob([
    name + "\n",
    await response.blob(),
  ]).arrayBuffer();
  row.bytes = await crypto.subtle.encrypt(
    cipher(row),
    await key(row.salt),
    payload,
  );
  await store("put", row);
  history.replaceState(null, "", "/offline.html");
  save.hidden = true;
  await show();
  notice.textContent = "Saved on this device.";
}
async function unlock(row) {
  if (Date.now() >= row.until) return show();
  const payload = new Uint8Array(
    await crypto.subtle.decrypt(cipher(row), await key(row.salt), row.bytes),
  );
  const split = payload.indexOf(10),
    link = document.createElement("a");
  link.download = new TextDecoder().decode(payload.subarray(0, split));
  link.href = URL.createObjectURL(
    new Blob([payload.subarray(split + 1)], {
      type: "application/octet-stream",
    }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  notice.textContent =
    "Unlocked. The exported download is no longer encrypted.";
}
async function act(task) {
  if (!form.reportValidity()) return;
  notice.textContent = "Working…";
  try {
    await task();
  } catch {
    notice.textContent =
      "Check your passphrase, browser storage and license. Saving needs a connection.";
  } finally {
    password.value = "";
  }
}
async function show() {
  list.replaceChildren();
  for (const row of await store("getAll")) {
    if (row.until <= Date.now()) {
      await store("delete", row.id);
      continue;
    }
    const entry = document.createElement("article");
    entry.textContent =
      "Order " +
      row.id.slice(0, 8) +
      " · Expires " +
      new Date(row.until).toLocaleDateString();
    entry.append(document.createElement("br"));
    for (const [label, handler] of [
      ["Unlock and download", () => act(() => unlock(row))],
      [
        "Remove",
        async () => {
          if (confirm("Remove this offline copy?")) {
            await store("delete", row.id);
            await show();
          }
        },
      ],
    ]) {
      const button = document.createElement("button");
      button.textContent = label;
      button.onclick = handler;
      entry.append(button);
    }
    list.append(entry);
  }
  if (!list.childElementCount) list.textContent = "No offline copies yet.";
}
form.onsubmit = (e) => {
  e.preventDefault();
  if (!save.hidden) act(add);
};
if (!crypto.subtle || !("serviceWorker" in navigator))
  notice.textContent =
    "Offline storage requires HTTPS and a supported browser.";
else {
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => {
      save.hidden = !/^[a-f0-9-]{36}$/.test(order);
    })
    .catch(() => (notice.textContent = "Unable to enable offline storage."));
  show().catch(() => (notice.textContent = "Browser storage is unavailable."));
}
