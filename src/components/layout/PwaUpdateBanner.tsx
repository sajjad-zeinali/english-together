import { useEffect, useState } from 'react';
import { applyPwaUpdate, PWA_UPDATE_EVENT } from '../../lib/pwaUpdate';

/**
 * Deliberate update gate: a deployment never reloads an open tab mid-form or
 * mid Study Room review. The waiting worker is activated only on user action.
 */
export function PwaUpdateBanner() {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const show = () => setAvailable(true);
    window.addEventListener(PWA_UPDATE_EVENT, show);
    return () => window.removeEventListener(PWA_UPDATE_EVENT, show);
  }, []);

  if (!available) return null;

  const reload = async () => {
    setBusy(true);
    try {
      await applyPwaUpdate();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(var(--et-bottom-chrome)+0.5rem)] z-[60] mx-auto max-w-md rounded-xl border border-indigo-300 bg-white p-3 shadow-lg shadow-slate-950/10 md:bottom-6 dark:border-indigo-700 dark:bg-slate-900"
    >
      <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
        A new version is ready.
      </p>
      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
        Reload when you are done with anything you are filling in.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => setAvailable(false)}
          className="min-h-9 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-60 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          Later
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void reload()}
          className="min-h-9 rounded-lg bg-indigo-600 px-3 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? 'Reloading…' : 'Reload now'}
        </button>
      </div>
    </div>
  );
}
