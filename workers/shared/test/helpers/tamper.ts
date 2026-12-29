/** The same signed value with another signature: the first character after the last dot (or of the whole value) is changed. Not the
 *  last one: in base64url its lowest bits mean nothing, so "...xx" was now and then the same signature and the test failed by chance. */
export function tampered(signed: string): string {
  const at = signed.lastIndexOf('.') + 1;
  return `${signed.slice(0, at)}${signed[at] === 'a' ? 'b' : 'a'}${signed.slice(at + 1)}`;
}
