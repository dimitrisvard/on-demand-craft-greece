#!/usr/bin/env node
// Generates the two pictures of every English blog article (featured + in-article detail) with Workers AI
// (FLUX.2 [klein] 9B) and writes them as WebP to public/blog-images/. Owner request, 18-19 Dec 2026: one featured
// and one in-text image per article, based on the title, with no text in them; the same two pictures serve every
// translation of the article.
//
//   CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… node scripts/article-images/generate.mjs
//
// Idempotent: a picture whose file already exists is skipped, unless its file name is listed in regen.json.
// Writes scripts/article-images/report-generate.json (counts and failures, never the token).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
process.on('uncaughtException', (e) => {
  console.log(`::error title=generate crashed::${String(e?.stack || e).replace(/\n/g, ' | ').slice(0, 900)}`);
  process.exit(1);
});
process.on('unhandledRejection', (e) => {
  console.log(`::error title=generate rejected::${String(e?.stack || e).replace(/\n/g, ' | ').slice(0, 900)}`);
  process.exit(1);
});
const { default: sharp } = await import('sharp');

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const MODEL = '@cf/black-forest-labs/flux-2-klein-9b';
const GEN_W = 1600;
const GEN_H = 896;
const CONCURRENCY = Number(process.env.IMG_CONCURRENCY || 4);

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) {
  console.error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
  process.exit(2);
}

const manifest = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
const regenFile = JSON.parse(readFileSync(join(here, 'regen.json'), 'utf8'));
const regen = new Set(regenFile.regen || []);
const LIMIT = Number(regenFile.limit || 0); // 0 = all

const jobs = [];
for (const a of manifest) {
  for (const kind of ['featured', 'detail']) {
    const spec = a[kind];
    const out = join(root, 'public', spec.file);
    if (existsSync(out) && !regen.has(spec.file)) continue;
    jobs.push({ slug: a.slug, kind, spec, out, seed: a.seed + (kind === 'detail' ? 5000 : 0) + (regen.has(spec.file) ? 77 : 0) });
  }
}
const todo = LIMIT > 0 ? jobs.slice(0, LIMIT) : jobs;
console.log(`pictures to make: ${todo.length} (of ${manifest.length * 2}; regen list ${regen.size})`);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runOne(job) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODEL}`;
  let lastErr = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const form = new FormData();
      form.append('prompt', job.spec.prompt);
      form.append('width', String(GEN_W));
      form.append('height', String(GEN_H));
      form.append('seed', String(job.seed));
      const res = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      const ct = res.headers.get('content-type') || '';
      let buf;
      if (ct.startsWith('image/')) {
        buf = Buffer.from(await res.arrayBuffer());
      } else {
        const body = await res.json().catch(() => ({}));
        if (!res.ok || body.success === false) {
          lastErr = `HTTP ${res.status} ${JSON.stringify(body.errors || body).slice(0, 300)}`;
          if (res.status === 401 || res.status === 403) throw Object.assign(new Error(lastErr), { fatal: true });
          await sleep(2000 * attempt);
          continue;
        }
        const b64 = body?.result?.image ?? body?.image;
        if (!b64) {
          lastErr = 'no image in response';
          await sleep(2000 * attempt);
          continue;
        }
        buf = Buffer.from(b64, 'base64');
      }
      mkdirSync(dirname(job.out), { recursive: true });
      await sharp(buf)
        .resize(job.spec.w, job.spec.h, { fit: 'cover', position: 'centre' })
        .webp({ quality: 78, effort: 5 })
        .toFile(job.out);
      return { ok: true };
    } catch (e) {
      if (e.fatal) throw e;
      lastErr = String(e?.message || e).slice(0, 300);
      await sleep(2000 * attempt);
    }
  }
  return { ok: false, error: lastErr };
}

const failures = [];
let done = 0;
let idx = 0;
let fatal = null;
async function worker() {
  while (idx < todo.length && !fatal) {
    const job = todo[idx++];
    try {
      const r = await runOne(job);
      if (!r.ok) failures.push({ file: job.spec.file, error: r.error });
    } catch (e) {
      fatal = String(e.message || e);
    }
    done++;
    if (done % 20 === 0) console.log(`${done}/${todo.length}`);
  }
}
const t0 = Date.now();
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
const present = manifest.flatMap((a) => [a.featured.file, a.detail.file]).filter((f) => existsSync(join(root, 'public', f))).length;
const report = {
  at: new Date().toISOString(),
  model: MODEL,
  attempted: todo.length,
  failed: failures.length,
  fatal,
  present,
  expected: manifest.length * 2,
  seconds: Math.round((Date.now() - t0) / 1000),
  failures,
};
writeFileSync(join(here, 'report-generate.json'), JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ ...report, failures: failures.slice(0, 5) }));
if (fatal) console.log(`::error title=fatal::${fatal.slice(0, 600)}`);
for (const f of failures.slice(0, 3)) console.log(`::warning title=failed ${f.file}::${String(f.error).slice(0, 400)}`);
console.log(`::notice title=generate summary::attempted ${report.attempted}, failed ${report.failed}, present ${report.present}/${report.expected}, ${report.seconds}s`);
if (fatal) process.exit(1);
