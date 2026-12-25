// Types for the unchanged Vercel handlers in <repo>/api/*.js that microns-ops loads lazily through the shim
// (workers/shared/src/compat/vercel-node.ts). The wildcards keep tsconfig free of allowJs: wrangler (esbuild)
// bundles the JS files, but they are never type-checked here. The signature matches VercelHandler.

declare module '*/api/marketing.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/notifications.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/gsc.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/tenders.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/tender-scan.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/funded-startups.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/scrape-website.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/scrape-company-profile.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/api/scan-directory.js' {
  const handler: (req: any, res: any) => unknown;
  export default handler;
}

declare module '*/lib/notice.js' {
  export function setNoticeRouter(fn: ((type: string, text: string) => Promise<void>) | null): void;
  export function sendOwnerNotice(type: string, text: string): Promise<void>;
}

declare module '*/lib/scoring.js' {
  export function scoreTender(tender: { title?: string; description?: string; cpvCodes?: string[] }): { score: number; matchedKeywords: string[]; matchedCpv: string[]; isRelevant: boolean };
}

declare module '*/lib/connectors/ted.js' {
  export const TED_SEARCH_URL: string;
  export const CC3: Readonly<Record<string, string>>;
  export function tedNoticeUrl(publicationNumber: string): string;
}
