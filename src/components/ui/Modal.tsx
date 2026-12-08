import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Portals live outside #root, so the app can be inert while a dialog is open.
// A counter keeps nested/StrictMode lifecycles from restoring inert too early.
let openDialogCount = 0;
let rootInertBefore: string | null = null;

function focusableIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) =>
      element.getClientRects().length > 0 && element.getAttribute('aria-hidden') !== 'true',
  );
}

export function Modal({ open, title, onClose, children }: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // Parent re-renders (typing in a form) must not restart focus management.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const root = document.getElementById('root');
    if (openDialogCount === 0 && root) {
      rootInertBefore = root.getAttribute('inert');
      root.setAttribute('inert', '');
    }
    openDialogCount += 1;

    const documentElement = document.documentElement;
    const visualViewport = window.visualViewport;
    // The virtual keyboard shrinks the visual viewport but not dvh on iOS.
    // Publish a finite, positive height so the dialog can cap itself to it.
    const updateViewportHeight = () => {
      const height = visualViewport?.height;
      const safeHeight =
        typeof height === 'number' && Number.isFinite(height) && height > 0
          ? height
          : window.innerHeight;
      documentElement.style.setProperty('--et-vv-height', `${safeHeight}px`);
    };
    updateViewportHeight();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const active = document.activeElement;
        const nestedDialog = active instanceof Element ? active.closest('[role="dialog"]') : null;
        // A nested popover (the Jalali date picker) closes itself first.
        if (nestedDialog && nestedDialog !== dialogRef.current) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusables = focusableIn(dialog);
      if (focusables.length === 0) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;
      // The Jalali date picker portals its own dialog after this one. While it
      // is open, wrap Tab inside that nested dialog instead of yanking focus
      // back here or letting focus escape to the browser chrome.
      const nestedDialog =
        active instanceof Element ? active.closest<HTMLElement>('[role="dialog"]') : null;
      if (nestedDialog && nestedDialog !== dialog) {
        const nestedFocusables = focusableIn(nestedDialog);
        if (nestedFocusables.length === 0) return;
        const firstNested = nestedFocusables[0];
        const lastNested = nestedFocusables[nestedFocusables.length - 1];
        if (event.shiftKey && active === firstNested) {
          event.preventDefault();
          lastNested.focus();
        } else if (!event.shiftKey && active === lastNested) {
          event.preventDefault();
          firstNested.focus();
        }
        return;
      }
      if (!active || !dialog.contains(active)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && (active === first || active === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    visualViewport?.addEventListener('resize', updateViewportHeight);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const dialog = dialogRef.current;
    const initialTarget = dialog ? focusableIn(dialog)[0] ?? dialog : null;
    initialTarget?.focus();

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      visualViewport?.removeEventListener('resize', updateViewportHeight);
      documentElement.style.removeProperty('--et-vv-height');
      document.body.style.overflow = previousOverflow;

      openDialogCount = Math.max(0, openDialogCount - 1);
      if (openDialogCount === 0 && root) {
        if (rootInertBefore === null) root.removeAttribute('inert');
        else root.setAttribute('inert', rootInertBefore);
      }
      const restore = restoreFocusRef.current;
      if (restore && restore.isConnected) restore.focus();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-4">
      <div
        aria-hidden="true"
        className="et-fade-in absolute inset-0 bg-slate-950/50 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="et-dialog et-dialog-in relative z-10 w-full max-w-lg overflow-y-auto rounded-t-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-950/20 focus:outline-none sm:rounded-2xl dark:border-slate-700 dark:bg-slate-900"
      >
        <div className="mb-5 flex items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-slate-800">
          <h2 id={titleId} className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
