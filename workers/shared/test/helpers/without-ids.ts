/**
 * A text without its random ids and times, for tests that look for a SHORT name or number that must not be in it.
 * Letters a to f and digits also occur in a random id: `f1adaa62-…` holds "ada", `…T10:00:00.777Z` holds "777".
 * Such a test fails by chance, and one failed test stops a deploy. Only whole UUIDs, hashes (32 or more hex
 * characters) and ISO times are taken out, so a name or number that really leaked is still found.
 */
export function withoutIds(text: string): string {
  return text
    .replace(/(?<![0-9a-z])[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}(?![0-9a-z])/gi, '<id>')
    .replace(/(?<![0-9a-z])[0-9a-f]{32,}(?![0-9a-z])/gi, '<hash>')
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?/g, '<time>');
}
