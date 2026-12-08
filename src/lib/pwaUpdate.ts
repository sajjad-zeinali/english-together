/** Bridge between the service-worker registration (outside React) and the UI. */

export const PWA_UPDATE_EVENT = 'et:pwa-update-available';

type Updater = () => Promise<void>;

let updater: Updater | null = null;

/** Called once from main.tsx with the updater returned by registerSW(). */
export function registerPwaUpdater(next: Updater): void {
  updater = next;
}

/** Activates the waiting service worker and reloads into the new version. */
export async function applyPwaUpdate(): Promise<void> {
  if (updater) {
    await updater();
    return;
  }
  // Defensive fallback if the event fired before registration completed.
  window.location.reload();
}
