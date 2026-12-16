import { createHash } from 'node:crypto';

/**
 * What a file holds at some point in time. Anything that cannot be shown and edited as UTF-8 text
 * is `opaque`: it is tracked by hash only and can be reviewed as a whole, never change by change.
 */
export type Content =
  | { readonly kind: 'absent' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'opaque'; readonly hash: string };

export const ABSENT: Content = { kind: 'absent' };

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

export function textContent(text: string): Content {
  return { kind: 'text', text };
}

export function opaqueContent(bytes: Uint8Array | string): Content {
  return { kind: 'opaque', hash: createHash('sha256').update(bytes).digest('hex') };
}

export function decodeContent(bytes: Uint8Array): Content {
  if (bytes.byteLength > MAX_TEXT_BYTES || bytes.includes(0)) {
    return opaqueContent(bytes);
  }
  try {
    // Also strips the BOM, as VS Code does when it loads a document.
    return textContent(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return opaqueContent(bytes);
  }
}

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/** Line endings are ignored, because the diff editor does not show them either. */
export function sameContent(a: Content, b: Content): boolean {
  if (a.kind === 'text' && b.kind === 'text') {
    return a.text === b.text || splitLines(a.text).join('\n') === splitLines(b.text).join('\n');
  }
  if (a.kind === 'opaque' && b.kind === 'opaque') {
    return a.hash === b.hash;
  }
  return a.kind === b.kind;
}
