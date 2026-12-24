// Only an installed shell that advertises manual staging owns this endpoint.
// WebView reloads on the same origin and the new document verifies its own ID.
const receipt = "foundation.refresh.v1";

export function rememberRefresh(target = "", previous = "") {
  try {
    sessionStorage.setItem(receipt, JSON.stringify({ target, previous, at: Date.now() }));
  } catch { /* A disabled storage area shouldn't prevent a manual reload. */ }
}

export function refreshReceipt() {
  try {
    const raw = sessionStorage.getItem(receipt);
    if (!raw) return null;
    const { target, previous, at } = JSON.parse(raw);
    if (!Number.isFinite(at) || Math.abs(Date.now() - at) > 120000) return null;
    if (!target) return { success: "Refreshed" };
    const active = document.querySelector<HTMLMetaElement>('meta[name="foundation-build"]')?.content;
    if (active !== target) return { error: "Update didn’t start. Previous version restored." };
    return { success: previous === active ? "Up to date" : "App updated" };
  } catch { return null; }
}

export function clearRefreshReceipt() {
  try { sessionStorage.removeItem(receipt); } catch { /* Optional receipt. */ }
}

export async function refreshInstalled() {
  if (typeof document === "undefined" || !document.querySelector('meta[name="foundation-refresh"]')) return false;
  const active = document.querySelector<HTMLMetaElement>('meta[name="foundation-build"]')?.content;
  if (!active) return false;
  for (let poll = 0; poll < 240; poll++) {
    const response = await fetch("/api/native-shell/refresh", {
      cache: "no-store",
      headers: { "X-Web-Refresh": poll ? "status" : "check" },
    });
    if (!response.ok) break;
    const target = await response.text();
    if (/^[a-f0-9]{64}$/.test(target)) {
      rememberRefresh(target, active);
      window.location.reload();
      return true;
    }
    if (target !== "checking") break;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error("Couldn’t verify the update. Please try again.");
}
