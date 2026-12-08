import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

type ToastKind = 'success' | 'error' | 'info';
interface Toast {
  id: number;
  message: string;
  kind: ToastKind;
}

interface ToastValue {
  showToast: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastValue | null>(null);

const STYLES: Record<ToastKind, string> = {
  success: 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100',
  error: 'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-100',
  info: 'border-slate-400 bg-white text-slate-900 dark:bg-slate-800 dark:text-slate-100',
};

const TOAST_MOTION = 'et-rise shadow-lg shadow-slate-950/10';

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((message: string, kind: ToastKind = 'info') => {
    // Defense in depth: never render an arbitrary object as "[object Object]".
    const safeMessage =
      typeof message === 'string' && message.trim()
        ? message
        : 'Something went wrong. Please try again.';
    const id = Date.now() + Math.random();
    setToasts((current) => [...current, { id, message: safeMessage, kind }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
    }, 4500);
  }, []);

  const value = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Portaled outside #root: Modals make #root inert, which would suppress
          live-region announcements for toasts shown while a dialog is open. */}
      {createPortal(
        <div
          className="pointer-events-none fixed bottom-[var(--et-bottom-chrome)] left-[var(--et-gutter-left)] right-[var(--et-gutter-right)] z-50 flex flex-col items-center gap-2 md:bottom-6 md:left-4 md:right-4"
          aria-live="polite"
        >
          {toasts.map((toast) => (
            <div
              key={toast.id}
              role={toast.kind === 'error' ? 'alert' : 'status'}
              className={`pointer-events-auto w-full max-w-md rounded-xl border-l-4 px-4 py-3 text-sm ${TOAST_MOTION} ${STYLES[toast.kind]}`}
            >
              {toast.message}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}
