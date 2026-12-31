const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export function isLocalHostname(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return LOCAL_HOSTNAMES.has(normalized) || normalized.endsWith('.local');
}

/**
 * Redirects any non-local production http:// request to https:// before rendering.
 */
export function enforceHttpsInProduction(): void {
  if (typeof window === 'undefined') return;
  if (import.meta.env.DEV) return;
  if (window.location.protocol !== 'http:') return;
  if (isLocalHostname(window.location.hostname)) return;

  const target = new URL(window.location.href);
  target.protocol = 'https:';
  window.location.replace(target.toString());
}

/**
 * Returns true when running over HTTPS or on a local loopback dev host.
 */
export function isSecureOriginContext(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.location.protocol === 'https:' ||
    isLocalHostname(window.location.hostname)
  );
}

/**
 * Normalizes and validates an external URL so production traffic strictly uses https://.
 * Returns null if the URL is invalid or uses an unsafe scheme.
 */
export function enforceHttpsUrl(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString().replace(/\/$/, '');
    }
    if (parsed.protocol === 'http:') {
      if (isLocalHostname(parsed.hostname) && import.meta.env.DEV) {
        return parsed.toString().replace(/\/$/, '');
      }
      parsed.protocol = 'https:';
      return parsed.toString().replace(/\/$/, '');
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Returns the app origin guaranteed to use https:// in non-local production environments.
 */
export function getSafeAppOrigin(): string {
  if (typeof window === 'undefined') return '';
  const origin = window.location.origin;
  if (window.location.protocol === 'http:' && !isLocalHostname(window.location.hostname)) {
    return origin.replace(/^http:\/\//i, 'https://');
  }
  return origin;
}
