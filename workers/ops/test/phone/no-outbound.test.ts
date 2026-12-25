// There is no code that calls anybody (docs/roadmap/PLAN.md WP 5.1: no outbound calls ever). A visitor's
// browser calls our own application only (WP 5.2; the token: web-call.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = new URL('../../../../', import.meta.url).pathname;
const SELF = new Set(['node_modules', 'dist', '.wrangler', 'test', 'tests']);

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    if (SELF.has(e.name)) return [];
    const path = join(dir, e.name);
    return e.isDirectory() ? files(path) : /\.(?:ts|tsx|js|mjs|cjs|jsonc?|yml|yaml)$/.test(e.name) ? [path] : [];
  });
}
const SOURCES = ['workers/ops/src', 'workers/site/src', 'workers/shared/src', 'middleware', 'src', 'scripts', '.github'].flatMap(files).map((path) => ({ path, text: readFileSync(join(ROOT, path), 'utf8') }));

describe('no outbound call', () => {
  it('the telephone API is used in one file, and there only for recordings', () => {
    const users = SOURCES.filter((f) => /api(?:\.[\w-]+)*\.twilio\.com/.test(f.text)).map((f) => f.path);
    expect(users).toEqual(['workers/ops/src/phone/recording.ts']);
    const text = SOURCES.find((f) => f.path === users[0])?.text ?? '';
    const paths = [...text.matchAll(/await call\('[a-z]+', `([^`]+)`/g)].map((m) => m[1].replace(/\$\{[^}]+\}/g, '*'));
    expect(paths.sort()).toEqual(['/Calls/*/Recordings.json', '/Calls/*/Recordings/*.json', '/Recordings/*.json', '/Recordings/*.mp3']);
  });

  it('nothing creates a call, and no answer to the telephone service dials', () => {
    const bad = /\/Calls(?:\.json)?['"`?]|calls\.create\(|<Dial\b|<Refer\b|<Sip\b|from ['"]twilio['"]|"twilio"\s*:/;
    expect(SOURCES.filter((f) => bad.test(f.text)).map((f) => f.path)).toEqual([]);
  });

  it('the call button (roadmap WP 5.2): the SDK is used in one lazily loaded file, which hands over the page language only', () => {
    expect(SOURCES.filter((f) => /['"]@twilio\/voice-sdk['"]/.test(f.text)).map((f) => f.path)).toEqual(['src/lib/browserCallDevice.ts']);
    const device = SOURCES.find((f) => f.path === 'src/lib/browserCallDevice.ts')?.text ?? '';
    expect([...device.matchAll(/\.connect\(([^\n]*)\);/g)].map((m) => m[1])).toEqual(['{ params: { lang } }']);
    expect(SOURCES.filter((f) => /browserCallDevice/.test(f.text)).flatMap((f) => [...f.text.matchAll(/^.*(?:import|from).*browserCallDevice.*$/gm)].map((m) => [f.path, m[0].trim()]))).toEqual([['src/lib/browserCall.ts', "const device = await import('./browserCallDevice');"]]);
    expect(SOURCES.filter((f) => /incoming: \{ allow: true|outgoing_application_params|sdk\.twilio\.com/.test(f.text)).map((f) => f.path)).toEqual([]);
  });
});
