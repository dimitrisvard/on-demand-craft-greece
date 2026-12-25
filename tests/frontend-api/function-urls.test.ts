// Function and storage URLs built in dashboard pages (PHASE7_SPEC.md §4.15.1, F7-32): every browser data-plane URL
// is resolved at run time through dataBaseUrl(), so a page served on a micronshub host by a same-origin build calls
// its own origin, and every other build calls VITE_SUPABASE_URL exactly as before.
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ts from 'typescript';
import { act, flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

const BUILD_URL = 'https://build-data.example.test';
const ARTICLE_ID = '11111111-2222-4333-8444-555555555555';

// ----- static checks -----

function repoRoot(): string {
  const testPath = expect.getState().testPath;
  if (!testPath) throw new Error('test path unknown');
  return resolve(testPath, '../../..');
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

function isImportMetaEnv(node: ts.Node): boolean {
  return (
    ts.isPropertyAccessExpression(node) &&
    node.name.text === 'env' &&
    ts.isMetaProperty(node.expression) &&
    node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
    node.expression.name.text === 'meta'
  );
}

/** 1-based lines whose code (never a comment) reads VITE_SUPABASE_URL from import.meta.env. */
function supabaseUrlReads(fileName: string, text: string): number[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const lines: number[] = [];
  const hit = (node: ts.Node) => lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'VITE_SUPABASE_URL' && isImportMetaEnv(node.expression)) hit(node);
    if (
      ts.isElementAccessExpression(node) &&
      isImportMetaEnv(node.expression) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      node.argumentExpression.text === 'VITE_SUPABASE_URL'
    ) {
      hit(node);
    }
    if (ts.isVariableDeclaration(node) && node.initializer && isImportMetaEnv(node.initializer) && ts.isObjectBindingPattern(node.name)) {
      for (const el of node.name.elements) {
        const key = el.propertyName ?? el.name;
        if ((ts.isIdentifier(key) || ts.isStringLiteral(key)) && key.text === 'VITE_SUPABASE_URL') hit(el);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return lines;
}

/**
 * 1-based lines where code (never a comment) uses `import.meta.env` other than as the object of a plain property
 * read `import.meta.env.<NAME>`. A Vite build replaces `import.meta.env.<NAME>` by that one value, but inlines the
 * whole build env (every VITE_* variable, the ones vite.config.ts keeps out of the client included) wherever the
 * bare object is used: passed or returned, spread, destructured, read with brackets or with `?.`.
 */
function bareImportMetaEnvUses(fileName: string, text: string): number[] {
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind);
  const lines: number[] = [];
  const visit = (node: ts.Node): void => {
    if (isImportMetaEnv(node)) {
      const parent = node.parent;
      const plainRead =
        ts.isPropertyAccessExpression(parent) &&
        parent.expression === node &&
        !parent.questionDotToken &&
        ts.isIdentifier(parent.name);
      if (!plainRead) lines.push(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return lines;
}

/** The dashboard files whose function and storage URLs were built from VITE_SUPABASE_URL (§3.3 rows 14, 14b). */
const CALL_SITES: Record<string, number> = {
  'src/pages/dashboard/SettingsPage.tsx': 1,
  'src/pages/dashboard/AutoBlogDashboard.tsx': 1,
  'src/pages/dashboard/BlogEditor.tsx': 4,
  'src/pages/dashboard/BlogList.tsx': 3,
  'src/pages/dashboard/TenderMonitorPage.tsx': 1,
  'src/components/dashboard/SocialPostDialog.tsx': 1,
  'src/pages/dashboard/LeadMonitorPage.tsx': 1,
};

describe('data-plane URLs in src/ (static)', () => {
  it('the scanner finds code reads and ignores comments', () => {
    const sample = [
      '// import.meta.env.VITE_SUPABASE_URL in a line comment',
      '/* `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/x` */',
      '/**',
      ' * import.meta.env.VITE_SUPABASE_URL in a JSDoc line',
      ' */',
      'const a = import.meta.env.VITE_SUPABASE_URL;',
      "const b = import.meta.env['VITE_SUPABASE_URL'];",
      'const { VITE_SUPABASE_URL } = import.meta.env;',
      'const c = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/y`;',
      'const d = import.meta.env.VITE_SUPABASE_ANON_KEY;',
      "const e = 'import.meta.env.VITE_SUPABASE_URL';",
      'const f = other.env.VITE_SUPABASE_URL;',
    ].join('\n');
    expect(supabaseUrlReads('sample.tsx', sample)).toEqual([6, 7, 8, 9]);
  });

  it('no file under src/ other than data-url.ts reads import.meta.env.VITE_SUPABASE_URL in code', () => {
    const root = repoRoot();
    const readers = sourceFiles(join(root, 'src'))
      .flatMap((file) => supabaseUrlReads(file, readFileSync(file, 'utf8')).map((line) => `${relative(root, file)}:${line}`))
      .filter((at) => !at.startsWith('src/integrations/supabase/data-url.ts:'));
    expect(readers).toEqual([]);
    // data-url.ts itself reads it exactly once, as a plain property read.
    expect(supabaseUrlReads('data-url.ts', readFileSync(join(root, 'src/integrations/supabase/data-url.ts'), 'utf8'))).toHaveLength(1);
  });

  it('the bare-object scanner flags every use other than import.meta.env.<NAME> and ignores comments', () => {
    const sample = [
      '// return import.meta.env as Env; in a line comment',
      '/* const all = { ...import.meta.env }; */',
      'const a = import.meta.env.VITE_SUPABASE_URL;',
      'const b = import.meta.env.MODE === "production";',
      'const c = import.meta.env as Record<string, string>;',
      'const d = { ...import.meta.env };',
      'const { VITE_X } = import.meta.env;',
      "const e = import.meta.env['VITE_X'];",
      'const f = import.meta.env?.VITE_X;',
      'use(import.meta.env);',
      'const g = Object.keys(import.meta.env);',
      "const h = 'import.meta.env';",
      'const i = other.meta.env;',
    ].join('\n');
    expect(bareImportMetaEnvUses('sample.tsx', sample)).toEqual([5, 6, 7, 8, 9, 10, 11]);
  });

  it('no file under src/ uses the bare import.meta.env object (a build would inline every VITE_* variable)', () => {
    const root = repoRoot();
    const uses = sourceFiles(join(root, 'src')).flatMap((file) =>
      bareImportMetaEnvUses(file, readFileSync(file, 'utf8')).map((line) => `${relative(root, file)}:${line}`),
    );
    expect(uses).toEqual([]);
  });

  it.each(Object.entries(CALL_SITES))('%s imports dataBaseUrl and calls it at its %i call site(s)', (file, count) => {
    const text = readFileSync(join(repoRoot(), file), 'utf8');
    const imports = text.match(/^import \{ dataBaseUrl \} from ["']@\/integrations\/supabase\/data-url["'];$/gm) ?? [];
    expect(imports).toHaveLength(1);
    expect(text.match(/dataBaseUrl\(\)/g) ?? []).toHaveLength(count);
  });

  it('LeadMonitorPage resolves its base URL per render; TenderMonitorPage keeps its variable', () => {
    const root = repoRoot();
    expect(readFileSync(join(root, 'src/pages/dashboard/LeadMonitorPage.tsx'), 'utf8')).toMatch(/^ {2}const supabaseUrl = dataBaseUrl\(\);$/m);
    expect(readFileSync(join(root, 'src/pages/dashboard/TenderMonitorPage.tsx'), 'utf8')).toMatch(/^ {2}const supabaseUrl = dataBaseUrl\(\);$/m);
  });

  it('the client takes its URL and key from data-url.ts and keeps the supabase export', () => {
    const text = readFileSync(join(repoRoot(), 'src/integrations/supabase/client.ts'), 'utf8');
    expect(text).toMatch(/import \{ dataAnonKey, dataBaseUrl \} from '\.\/data-url';/);
    expect(text).toMatch(/export const supabase = createClient<Database>\(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY\);/);
    expect(text).not.toMatch(/import\.meta\.env/);
  });

  it('the partner helpers keep their relative function paths (served by the same-origin router)', () => {
    const text = readFileSync(join(repoRoot(), 'src/utils/partnerAuthUtils.ts'), 'utf8');
    expect(text).toContain("fetch('/functions/v1/create-partner-auth-user'");
    expect(text).toContain("fetch('/functions/v1/update-partner-password'");
  });
});

// ----- the pages at run time -----

const state = vi.hoisted(() => ({
  article: null as Record<string, unknown> | null,
  // Built at run time: a made-up session token, never valid anywhere.
  token: ['session', 'token', 'for', 'tests'].join('-'),
}));
const SESSION_TOKEN = state.token;

vi.mock('@/integrations/supabase/client', () => {
  function query(table: string): Record<string, unknown> {
    const chain: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'neq', 'in', 'order', 'limit', 'upsert', 'update']) chain[name] = () => chain;
    const many = () => Promise.resolve({ data: [], error: null });
    chain.single = () => Promise.resolve({ data: table === 'articles' ? state.article : null, error: null });
    chain.maybeSingle = chain.single;
    chain.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => many().then(ok, ko);
    return chain;
  }
  return {
    supabase: {
      auth: {
        getSession: async () => ({ data: { session: { access_token: state.token } }, error: null }),
      },
      from: (table: string) => query(table),
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'staff-user', email: 'staff@example.test', role: 'admin' } }),
}));

const toastSpy = vi.hoisted(() => vi.fn());
vi.mock('@/components/ui/use-toast', () => ({ useToast: () => ({ toast: toastSpy }), toast: toastSpy }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastSpy }), toast: toastSpy }));

vi.mock('@/components/dashboard/PersistentDashboardLayout', () => ({
  default: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}));
vi.mock('@/components/dashboard/ImpressumSettingsForm', () => ({ default: () => null }));
vi.mock('@/components/dashboard/MediaLibraryModal', () => ({ default: () => null }));
vi.mock('@/components/dashboard/SocialPostDialog', () => ({ default: () => null }));
vi.mock('react-quill', async () => {
  const react = await import('react');
  // The editor's effects ask the instance for its Quill editor; none exists here.
  class FakeQuill extends react.Component<{ value?: string }> {
    getEditor(): null {
      return null;
    }
    render() {
      return react.createElement('textarea', { value: this.props.value ?? '', readOnly: true });
    }
  }
  return { default: FakeQuill };
});

// Every tab and menu is rendered open, so the buttons can be clicked without pointer emulation.
function passthrough(tag: string) {
  return ({ children }: { children?: ReactNode }) => createElement(tag, null, children);
}
vi.mock('@/components/ui/tabs', () => ({
  Tabs: passthrough('div'),
  TabsList: passthrough('div'),
  TabsTrigger: passthrough('span'),
  TabsContent: passthrough('section'),
}));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: passthrough('div'),
  DropdownMenuTrigger: passthrough('div'),
  DropdownMenuContent: passthrough('div'),
  DropdownMenuLabel: passthrough('div'),
  DropdownMenuSeparator: () => null,
  DropdownMenuItem: ({ children, onClick, disabled }: { children?: ReactNode; onClick?: () => void; disabled?: boolean }) =>
    createElement('button', { type: 'button', 'data-menu-item': '', onClick, disabled }, children),
}));

// Its own call to /api is not a data-plane call and has its own test (google-connection.test.tsx).
vi.mock('@/components/dashboard/GoogleConnectionCard', () => ({ default: () => null }));
// The fact check of a draft (roadmap WP 7.1) asks on every draft; its own test is fact-check-panel.test.tsx.
vi.mock('@/components/blog/FactCheckPanel', () => ({ default: () => null }));

const { default: SettingsPage } = await import('@/pages/dashboard/SettingsPage');
const { default: BlogEditor } = await import('@/pages/dashboard/BlogEditor');

/** Moves the jsdom page to `url` (vitest exposes the JSDOM instance as the global `jsdom`). */
function servePageAt(url: string): void {
  (globalThis as unknown as { jsdom: { reconfigure(o: { url: string }): void } }).jsdom.reconfigure({ url });
}

function buttonWithText(container: HTMLElement, text: RegExp): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find((b) => text.test(b.textContent ?? ''));
  if (!found) throw new Error(`no button ${String(text)}`);
  return found as HTMLButtonElement;
}

async function click(el: HTMLElement): Promise<void> {
  await act(async () => {
    el.click();
    await flush();
  });
}

let mounted: Mounted | null = null;

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', BUILD_URL);
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'build-anon-key');
  vi.stubEnv('VITE_DATA_PREVIEW_HOSTS', '');
  state.article = {
    id: ARTICLE_ID,
    title: 'Sheet metal tolerances',
    slug: 'sheet-metal-tolerances',
    content: '<p>Text</p>',
    excerpt: '',
    language: 'en',
    status: 'draft',
    translation_id: '66666666-7777-4888-8999-000000000000',
  };
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  servePageAt('http://localhost:3000/');
});

function sitemapAnswer(): Response {
  return jsonResponse(200, { stats: { type: 'complete', urls: 10, languages: 2, articles: 3 }, storage: { uploaded: [{ filename: 'sitemap-complete.xml', publicUrl: null, success: true }] } });
}

async function generateSitemap(): Promise<string[]> {
  const { calls } = stubFetch(() => sitemapAnswer());
  // SettingsPage reads its tab from ?tab= (rebuild Phase 6), so it renders inside a router.
  mounted = await render(createElement(MemoryRouter, { initialEntries: ['/dashboard/settings?tab=seo'] }, createElement(SettingsPage)));
  await click(buttonWithText(mounted.container, /Generate & Update Sitemap/));
  return calls.map((c) => c.url);
}

async function translateToGerman(): Promise<Array<{ url: string; auth: string | null }>> {
  const { calls } = stubFetch(() => jsonResponse(200, { success: true, details: { de: { success: true } } }));
  mounted = await render(
    createElement(
      MemoryRouter,
      { initialEntries: [`/dashboard/blog/edit/${ARTICLE_ID}`] },
      createElement(Routes, null, createElement(Route, { path: '/dashboard/blog/edit/:id', element: createElement(BlogEditor) })),
    ),
  );
  await act(async () => {
    await flush(10);
  });
  const german = Array.from(mounted.container.querySelectorAll<HTMLButtonElement>('button[data-menu-item]')).find((b) =>
    /German/.test(b.textContent ?? ''),
  );
  if (!german) throw new Error('no German menu item');
  await click(german);
  return calls.map((c) => ({ url: c.url, auth: c.headers.get('authorization') }));
}

describe('dashboard function calls at run time', () => {
  it('same-origin build on www: the SettingsPage sitemap call goes to the page origin', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt('https://www.micronshub.eu/dashboard/settings');
    expect(await generateSitemap()).toEqual(['https://www.micronshub.eu/functions/v1/generate-sitemap?type=complete']);
  });

  it('same-origin build on a tenant host: the BlogEditor translate call goes to the page origin with the session token', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt(`https://acme.micronshub.eu/dashboard/blog/edit/${ARTICLE_ID}`);
    expect(await translateToGerman()).toEqual([
      { url: 'https://acme.micronshub.eu/functions/v1/translate-article', auth: `Bearer ${SESSION_TOKEN}` },
    ]);
  });

  it('build without the flag (Vercel): both calls keep VITE_SUPABASE_URL as before', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '');
    servePageAt('https://www.micronshub.eu/dashboard/settings');
    expect(await generateSitemap()).toEqual([`${BUILD_URL}/functions/v1/generate-sitemap?type=complete`]);
    mounted?.unmount();
    mounted = null;
    expect((await translateToGerman()).map((c) => c.url)).toEqual([`${BUILD_URL}/functions/v1/translate-article`]);
  });

  it('same-origin build on a host that is not a data host: VITE_SUPABASE_URL', async () => {
    vi.stubEnv('VITE_DATA_SAME_ORIGIN', '1');
    servePageAt('https://example.test/dashboard/settings');
    expect(await generateSitemap()).toEqual([`${BUILD_URL}/functions/v1/generate-sitemap?type=complete`]);
  });
});
