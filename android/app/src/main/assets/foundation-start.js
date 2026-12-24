// Runs before the router, in the installed WebView only.
if (location.pathname === "/api/native-shell") {
  history.replaceState(history.state, "", "/" + location.search + location.hash);
}
document.documentElement.dataset.offlineShell = "1";
void navigator.serviceWorker?.getRegistration().then(worker => worker?.unregister()).catch(() => {});
void navigator.storage?.persist?.().catch(() => {});
