/** `url` when it is a path on this site, else null. A backslash counts as a slash in browsers: "/\host" leaves the site. */
export function safePath(url: unknown): string | null {
  return typeof url === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(url) ? url : null;
}
