/**
 * Strict URL allowlist for Markdown links.
 * Rejects javascript:, vbscript:, data:, file:, and unknown URI schemes.
 */
export function safeMarkdownUrlTransform(url: string): string {
  const trimmed = url.trim();
  if (trimmed.startsWith('#')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed, 'https://scripta.invalid');
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    ) {
      if (/^(https?:|mailto:)/i.test(trimmed)) {
        return trimmed;
      }
    }
  } catch {
    return '';
  }

  return '';
}
