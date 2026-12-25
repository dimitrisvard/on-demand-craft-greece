// First and last name of a customer or contact as one text, '' when both are empty. A request needs no name (roadmap
// WP 2.1), so either part can be null, undefined or blank.
export function personName(first: string | null | undefined, last: string | null | undefined): string {
  return [first, last].map((v) => v?.trim()).filter(Boolean).join(' ');
}
