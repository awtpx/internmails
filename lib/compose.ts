/** Cross-platform compose links: native mail app on mobile, Gmail web composer on desktop. */

export interface ComposeInput {
  to: string[];
  bcc: string[];
  subject: string;
  body: string;
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|BlackBerry|Opera Mini|IEMobile/i.test(ua)) return true;
  // iPadOS 13+ reports itself as desktop Safari.
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

const joinAddresses = (list: string[]) => list.map((a) => encodeURIComponent(a.trim())).join(',');

export function buildMailtoUrl({ to, bcc, subject, body }: ComposeInput): string {
  const params: string[] = [];
  if (bcc.length) params.push(`bcc=${joinAddresses(bcc)}`);
  params.push(`subject=${encodeURIComponent(subject)}`);
  // mailto requires CRLF line breaks for multi-line bodies.
  params.push(`body=${encodeURIComponent(body.replace(/\r?\n/g, '\r\n'))}`);
  return `mailto:${joinAddresses(to)}?${params.join('&')}`;
}

export function buildGmailUrl({ to, bcc, subject, body }: ComposeInput): string {
  const params = [
    'view=cm',
    'fs=1',
    `to=${joinAddresses(to)}`,
    bcc.length ? `bcc=${joinAddresses(bcc)}` : '',
    `su=${encodeURIComponent(subject)}`,
    `body=${encodeURIComponent(body)}`,
  ].filter(Boolean);
  return `https://mail.google.com/mail/?${params.join('&')}`;
}

/** Opens the right composer for the device. Returns which target was used. */
export function launchCompose(input: ComposeInput): 'mailto' | 'gmail' {
  if (isMobileDevice()) {
    window.location.href = buildMailtoUrl(input);
    return 'mailto';
  }
  // Note: with `noopener`, window.open() returns null even when the tab opens.
  window.open(buildGmailUrl(input), '_blank', 'noopener,noreferrer');
  return 'gmail';
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}
