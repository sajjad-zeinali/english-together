export async function copyText(value: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the legacy path (e.g. insecure origins).
  }

  try {
    const element = document.createElement('textarea');
    element.value = value;
    element.style.position = 'fixed';
    element.style.opacity = '0';
    document.body.appendChild(element);
    element.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(element);
    return ok;
  } catch {
    return false;
  }
}
