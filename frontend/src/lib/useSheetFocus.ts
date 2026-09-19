import { useEffect, useId, type RefObject } from "react";

const controls = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

function topSheet() {
  const sheets = document.querySelectorAll<HTMLElement>("[data-bottom-sheet-panel]");
  return sheets[sheets.length - 1];
}

function ownsKeyboard(el: HTMLElement) {
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el.isContentEditable;
}

// Focus the panel, never a text field: opening a sheet must not summon the
// Android IME or steal focus from a caller's deliberately auto-focused input.
export function useSheetFocus(panelRef: RefObject<HTMLElement>, label?: string) {
  const headingId = useId();

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const heading = panel.querySelector<HTMLElement>("h1, h2, h3, h4, [role=heading]");
    if (!label && heading) {
      if (!heading.id) heading.id = headingId;
      panel.setAttribute("aria-labelledby", heading.id);
    }

    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (topSheet() !== panel || panel.contains(active)) return;
      if (active instanceof HTMLElement && ownsKeyboard(active)) return;
      panel.focus({ preventScroll: true });
    });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Tab" || topSheet() !== panel) return;
      const focusable = Array.from(panel!.querySelectorAll<HTMLElement>(controls))
        .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest("[inert]"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!first || !panel!.contains(active) || active === panel || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus({ preventScroll: true });
        if (!first) panel!.focus({ preventScroll: true });
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      // Wait until React has removed the outgoing portal and mounted any
      // replacement. Never reopen an IME or pull focus out of a newer sheet.
      queueMicrotask(() => {
        const active = document.activeElement;
        if (!previous?.isConnected || ownsKeyboard(previous)) return;
        if (active && active !== document.body && !panel.contains(active)) return;
        const top = topSheet();
        if (top && !top.contains(previous)) return;
        previous.focus({ preventScroll: true });
      });
    };
  }, [headingId, label, panelRef]);
}
