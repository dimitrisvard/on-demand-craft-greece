// Public object reads (GET/HEAD /storage/v1/object/public/…), also served in-process by the site
// (PHASE7_SPEC.md §4.10.3, §4.13).
// Wave-0 stub (WP7-0): the exported signatures are the frozen contract (G7-10); WP7-6 implements the bodies.

export async function servePublicObject(
  store: R2Bucket,
  bucket: string,
  rawPath: string,
  method: 'GET' | 'HEAD',
  tenantSlugs: ReadonlySet<string>,
): Promise<Response> {
  throw new Error('not implemented: WP7-6');
}
