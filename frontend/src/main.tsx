import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import App from "./App";
import "./index.css";

// Barcode scanning is a core quick action, but its decoder is intentionally a
// separate ~400kB chunk. Load/parse it and enumerate camera labels once the
// initial UI is idle, so a cold Scan tap normally has only the physical camera
// startup left to wait for. enumerateDevices does not activate the camera.
function prewarmBarcodeScanner() {
  void import("./components/BarcodeScanner")
    .then((module) => module.prewarmBarcodeCamera())
    .catch(() => {
      // Speculative only; the scanner's normal mount remains the retry path.
    });
}

if ("requestIdleCallback" in window) {
  window.requestIdleCallback(prewarmBarcodeScanner, { timeout: 2500 });
} else {
  globalThis.setTimeout(prewarmBarcodeScanner, 1000);
}

// Without this, the browser's own native scroll restoration on back/forward
// navigation runs *in addition to* (and racing against) the app's own
// explicit window.scrollTo calls (see App.tsx's AppRoutes and
// lib/dashboardScroll.ts) — whichever one wins depends on paint/effect
// timing that varies by device and load, which is exactly what read as
// "sometimes the scroll position is right, sometimes it isn't." Setting this
// once, before the app ever navigates, hands scroll position entirely to
// our own code.
if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

// Browser worker updates only. Android stages its own updates between launches.
if (!document.documentElement.dataset.offlineShell && "serviceWorker" in navigator && navigator.serviceWorker.controller) {
  let reloadingForUpdate = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloadingForUpdate) return;
    reloadingForUpdate = true;
    window.location.reload();
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    mutations: { networkMode: "always", retry: false },
    queries: {
      networkMode: "always",
      staleTime: 60_000,
      retry: false,
    },
  },
});

window.addEventListener("macrotrack:refresh", () => {
  void queryClient.invalidateQueries({predicate:q => q.queryKey[0]!=="auth"});
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>
);
