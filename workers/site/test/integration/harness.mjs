#!/usr/bin/env node
// T2 harness: both Workers in real workerd (`wrangler dev` with the site and the ops config) in front of a local
// upstream stub (./stub-server.mjs). Used by vitest (globalSetup ./global-setup.mjs, in workers/site and
// workers/ops) and by shells:
//   node test/integration/harness.mjs up     long-running; Ctrl-C (SIGINT/SIGTERM) stops it
//   node test/integration/harness.mjs wait   waits up to 120 s for a running harness, prints the site URL
//
// What `up` does
//   1 starts the stub on 127.0.0.1:<free port>
//   2 writes copies of workers/site/wrangler.jsonc and workers/ops/wrangler.jsonc into a temp dir: absolute main,
//     assets directory and alias paths; SUPABASE_URL and API_FORWARD_ORIGIN -> the stub, ACCESS_TEAM_DOMAIN ->
//     the stub origin, ACCESS_AUD t2-aud, bucket vars t2-rfq / t2-articles, R2_ACCOUNT_ID t2account; the ops
//     queue consumer is removed (no real scan runs locally); a .dev.vars beside each copy with dummy values
//     (Turnstile: Cloudflare's always-pass test secret). The developer's own .dev.vars is never read or written.
//     Phase 4: the ops bindings that have no local simulation (ai, vectorize, browser) and the MCP Custom Domain
//     (routes) are removed from the generated ops config (OPS_REMOTE_ONLY_KEYS), so `wrangler dev --local` never
//     opens a remote session; the agent code checks those bindings per use.
//   3 uses ../../dist when dist/index.html exists, else a one-line shell in the temp dir (API tests need no build)
//   4 runs `wrangler dev -c site -c ops --local --persist-to <tmp>/state --port <free port>` with the wrangler of
//     workers/site/node_modules, and waits until the site answers and its OPS binding reaches microns-ops
//   5 publishes {site, stub, tmp} in workers/site/.wrangler/t2/urls.json (removed on exit) and, for processes it
//     starts, in T2_SITE_URL / T2_STUB_URL / T2_TMP
// No CPU limits apply locally; nothing calls production except Turnstile's siteverify (Cloudflare test keys).
//
// Profile 'agents' (Phase 4; T2_PROFILE=agents, `harness.mjs up --profile agents`, or startHarness({profile})):
//   - three Workers: `wrangler dev -c site -c ops -c mail` (site primary: every /api/agent/* request enters through
//     the site, as in production); startHarness({primary: 'ops'}) puts ops first instead, so its default fetch (the
//     MCP host branch) is the HTTP surface (requests carry Host: mcp.micronshub.eu). Only the primary is served
//     over HTTP; mail injection, crons and Workflows go through the Local Explorer API (<url>/cdn-cgi/local/explorer/api)
//   - generated ops config: the Phase 2 overrides, plus AGENT_STUBS (default 'llm,embed,vector,browser'), the
//     provider base URLs pointing at the stub (AGENT_LLM_BASE_URL, RESEND_API_BASE, TELEGRAM_API_BASE,
//     GMAIL_API_BASE, GOOGLE_TOKEN_URL), ACCESS_TEAM_DOMAIN -> the stub, MCP_ACCESS_AUD t2-aud-mcp; the consumers of
//     cad-jobs and agent-events kept (scrapes only with keepScrapesConsumer); secrets.required of the generated
//     config = the production list + AGENT_SECRET_NAMES (wrangler loads only listed names from .dev.vars), with
//     dummy values except CAD_UNFOLD_URL = the stub origin and AGENT_APPROVAL_SECRET = a random value of this run
//   - generated site config: the profile 'api' config, secrets.required + AGENT_APPROVAL_SECRET (same value)
//   - generated mail config: OPS entrypoint MailIngest kept, SUPABASE_URL -> the stub, secrets.required = the
//     production list + the names of mailSecrets (each with its value in the generated .dev.vars)
//   - the stub mounts the stub modules (./stubs/*.mjs: anthropic, resend, telegram, gmail, google-token, unfold,
//     postgrest); start-up fails unless wrangler's binding table of every Worker lists every name of its generated
//     secrets.required as a hidden value
//   - published: urls.agents.json (profile 'api' keeps urls.json) and T2_SITE_URL / T2_OPS_URL, T2_STUB_URL, T2_TMP,
//     T2_EXPLORER_URL, T2_APPROVAL_SECRET, T2_PROFILE
// Phase 5 (consolidated compute): the `containers` stanza is removed from every generated ops config
// (OPS_P5_STRIPPED_KEYS; a local container needs Docker and an image), and the profile 'agents' keeps only the
// Phase 4 consumers (AGENT_PROFILE_CONSUMERS, plus scrapes with keepScrapesConsumer), so the Phase 5 queues never
// run under it.
//
// Profile 'jobs' (Phase 5; T2_PROFILE=jobs, `harness.mjs up --profile jobs`, or startHarness({profile: 'jobs'})):
//   - two Workers: `wrangler dev -c site -c ops` (site primary: the marketing and CAD compat routes enter through
//     the site, as in production); crons, queues and Workflows go through the Local Explorer
//     (<url>/cdn-cgi/local/explorer/api, worker=microns-ops)
//   - generated ops config: every Phase 5 binding kept; the Phase 4 stub vars of profile 'agents' plus the Phase 5
//     T2-only vars pointing at the stub (JOBS_STUB_VARS: PULLPUSH_API_BASE, HN_API_BASE, XOMETRY_API_BASE,
//     INDEXNOW_API_BASE, AGENT_GEMINI_BASE_URL, CAD_CONTAINER_BASE_URL) and CAD_INPUT_HOSTS = the stub host; ai,
//     vectorize, browser, routes, analytics_engine_datasets (EVENTS) and containers removed; the consumers of
//     scrapes, translations, outbound-mail and cad-jobs kept (JOBS_PROFILE_CONSUMERS); secrets.required = the
//     production list + AGENT_SECRET_NAMES + JOBS_SECRET_NAMES (INDEXNOW_KEY and XOMETRY_TOKEN with a random value of
//     this run), CAD_UNFOLD_URL = the stub origin
//   - sources: every source of the Phase 5 ports points at the stub. The tender scan does not: api/tender-scan.js
//     (run in-process by the 'tender-scheduled' handler) reaches its portals and its alert host by country code,
//     with no base URL to replace. Rule for every T2 file of this profile: seed tender_connectors only with codes the
//     handler refuses before any I/O (such as XX), keep agent.growth.tenders in shadow whenever another code is
//     due, and restore a flag only after the runs it gates are final (the consumers read flags when they handle a
//     message)
//   - generated site config: the profile 'api' config, secrets.required + AGENT_APPROVAL_SECRET and CAD_COMPAT_TOKEN
//     (random values of this run)
//   - the stub mounts every module of AGENT_STUB_MODULES and JOBS_STUB_MODULES (pullpush, hn, xometry, indexnow,
//     google-ai-studio, storage, cad-container); start-up fails unless wrangler lists every generated secret name
//   - published: urls.jobs.json and T2_SITE_URL, T2_STUB_URL, T2_TMP, T2_EXPLORER_URL, T2_APPROVAL_SECRET,
//     T2_PROFILE, T2_INDEXNOW_KEY, T2_XOMETRY_TOKEN, T2_CAD_COMPAT_TOKEN (random test values, never real ones)
// Phase 7 (local D1, every profile; PHASE7_SPEC.md §5.5): startHarness generates every config with localData:
//   - d1_databases DB (database_id t2-microns-db, shared by every Worker; on ops migrations_dir = the absolute path
//     of workers/ops/migrations) and r2_buckets STORAGE_FILES (microns-storage) on site and ops; SUPABASE_URL = the
//     in-process origin https://data.microns.internal on every Worker, so server code reads and writes local D1 and
//     local R2 in-process; T2_DATA_STUB_URL = the stub (the stub bridge asks POST <stub>/__stub/data-override first,
//     so a stubRoute() registration for a /rest/v1, /auth/v1 or /storage/v1 path still answers and is recorded in
//     /__stub/calls) and T2_DATA_ADMIN = 1 (the T2-only /__t2/data endpoint of ops, reached through the site);
//     SUPABASE_SERVICE_ROLE_KEY = one random 64-character value of this run on every Worker (the in-process service
//     key, at least 32 characters, F7-5)
//   - `wrangler d1 migrations apply microns-db --local --persist-to <tmp>/state` with the generated ops config runs
//     before the Workers start, so the database holds 0001_schema.sql and 0002_seed.sql
//   - the stub's /__stub/seed, /__stub/rows/<table> and /__stub/postgrest/reset keep their shapes and act on local D1
//     through <primary>/__t2/data; its own /rest/v1 surface (called by tests directly) is the service-principal REST
//     surface on local D1 ({op: 'rest'})
//   - with primary 'ops', the generated ops config uses a generated entry module (<tmp>/ops/t2-entry.mjs) that
//     re-exports the ops Worker and routes /__t2/data to the ops data-plane app (which applies the T2 guard), because
//     the ops default fetch serves only the MCP host
//   - every instance runs with its own wrangler dev registry (<tmp>/registry unless WRANGLER_REGISTRY_PATH is set), so
//     the Local Explorer's ?worker=<name> never reaches a Worker of another wrangler session on the same machine
//   - profiles 'api', 'agents' and 'jobs' set no AUTH_JWT_SECRET: the site gate keeps its remote token check,
//     answered through the bridge by the tests' /auth/v1/user registrations
// Profile 'data' (Phase 7; T2_PROFILE=data, `harness.mjs up --profile data`; vitest.t2.data.config.ts in workers/ops):
//   - three Workers (site primary, ops, mail): the profile 'jobs' configs plus the mail Worker of the profile 'agents',
//     every stub module of 'agents' and 'jobs', and AUTH_JWT_SECRET = a random value of this run on site and ops
//     (DATA_SECRET_NAMES appended to their generated secrets.required), so tokens are verified locally as in
//     production; AUTH_REDIRECT_HOSTS adds 127.0.0.1 and localhost (redirects to them pass only under the T2 guard)
//   - published: urls.data.json and the variables of the profile 'jobs' (T2_OPS_URL unset; site primary)
// The production wrangler.jsonc files are never changed.

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, createWriteStream } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentStubModules, jobsStubModules, startStub } from './stub-server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE_DIR = path.resolve(HERE, '..', '..');
const OPS_DIR = path.resolve(SITE_DIR, '..', 'ops');
const MAIL_DIR = path.resolve(SITE_DIR, '..', 'mail');
const REPO_ROOT = path.resolve(SITE_DIR, '..', '..');
export const URLS_FILE = path.join(SITE_DIR, '.wrangler', 't2', 'urls.json');
/** urls file of a profile: urls.json for 'api' (Phase 2), urls.<profile>.json otherwise. */
export function urlsFile(profile = 'api') {
  return profile === 'api' ? URLS_FILE : path.join(SITE_DIR, '.wrangler', 't2', `urls.${profile}.json`);
}

const READY_TIMEOUT_MS = 120_000;
const DUMMY = 'dummy-not-a-secret';
// Cloudflare's documented always-pass Turnstile test secret (a public value).
const TURNSTILE_TEST_SECRET = '1x0000000000000000000000000000000AA';
// Access client ids the generated ACCESS_MACHINE_CLIENT_IDS maps to the two machine callers.
export const T2_COLLECTOR_CLIENT_ID = 't2-collector';
export const T2_MCP_CLIENT_ID = 't2-mcp';
// Top-level keys of workers/ops/wrangler.jsonc that are removed from every generated ops config (Phase 4).
export const OPS_REMOTE_ONLY_KEYS = ['ai', 'vectorize', 'browser', 'routes'];
export const PROFILES = ['api', 'agents', 'jobs'];
/** Profile of the Phase 7 data plane (local D1 with AUTH_JWT_SECRET); accepted wherever PROFILES is. */
export const DATA_PROFILE = 'data';
/** Every profile the harness starts. */
export const ALL_PROFILES = [...PROFILES, DATA_PROFILE];
/** In-process data origin of every Worker under localData (PHASE7_SPEC.md §4.1). */
export const INTERNAL_DATA_ORIGIN = 'https://data.microns.internal';
/** The local D1 database id every generated config shares. */
export const T2_D1_DATABASE_ID = 't2-microns-db';
/** Secret names the profile 'data' appends to the generated site and ops secrets.required (random value per run). */
export const DATA_SECRET_NAMES = ['AUTH_JWT_SECRET'];
// Top-level keys of workers/ops/wrangler.jsonc that are removed from every generated ops config (Phase 5).
export const OPS_P5_STRIPPED_KEYS = ['containers'];
// Consumers the profile 'agents' keeps (Phase 4 queues; scrapes only with keepScrapesConsumer).
export const AGENT_PROFILE_CONSUMERS = ['cad-jobs', 'agent-events'];
/** Phase 4 secret names the profile 'agents' appends to the generated ops secrets.required. */
export const AGENT_SECRET_NAMES = ['AI_GATEWAY_TOKEN', 'CAD_UNFOLD_URL', 'CAD_SHARED_SECRET', 'AGENT_APPROVAL_SECRET'];
export const AGENT_STUBS_DEFAULT = 'llm,embed,vector,browser';
// Profile 'jobs' (Phase 5).
/** Consumers the profile 'jobs' keeps. */
export const JOBS_PROFILE_CONSUMERS = ['scrapes', 'translations', 'outbound-mail', 'cad-jobs'];
/** Top-level keys removed from the generated ops config of the profile 'jobs' (besides the Phase 4 and Phase 5 sets). */
export const JOBS_STRIPPED_KEYS = ['analytics_engine_datasets'];
/** Phase 5 secret names the profile 'jobs' appends to the generated ops secrets.required (random values per run). */
export const JOBS_SECRET_NAMES = ['INDEXNOW_KEY', 'XOMETRY_TOKEN'];
/** Site secret names of the profile 'jobs' (random values per run). */
export const JOBS_SITE_SECRET_NAMES = ['AGENT_APPROVAL_SECRET', 'CAD_COMPAT_TOKEN'];
/** Phase 5 T2-only vars of the profile 'jobs' and their stub path (src/ports/p5.ts P5_T2_ONLY_VARS). */
export const JOBS_STUB_VARS = {
  PULLPUSH_API_BASE: '/pullpush',
  HN_API_BASE: '/hn',
  XOMETRY_API_BASE: '/xometry',
  INDEXNOW_API_BASE: '/indexnow',
  AGENT_GEMINI_BASE_URL: '/google-ai-studio',
  CAD_CONTAINER_BASE_URL: '/cad-container',
};

/** JSONC -> object: drops comments outside strings, then trailing commas. */
export function parseJsonc(text) {
  let out = '';
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (ch === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
    } else {
      out += ch;
      i++;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function knownProfile(profile) {
  return ALL_PROFILES.includes(profile);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function devVars(values) {
  return `${Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;
}

/** The generated site config, its .dev.vars and the ops config (pure: used by `up` and by tests of the harness). */
export function generateConfigs({
  stubUrl,
  tmp,
  assetsDir,
  omitSiteSecrets = [],
  siteVars = {},
  profile = 'api',
  approvalSecret = 'unset',
  opsVars = {},
  keepScrapesConsumer = false,
  mailSecrets = {},
  jobsSecrets = {},
  localData = false,
  serviceKey = DUMMY,
  dataSecrets = {},
}) {
  if (!knownProfile(profile)) throw new Error(`unknown T2 profile ${profile}`);
  const generated = baseConfigs({ stubUrl, tmp, assetsDir, omitSiteSecrets, siteVars, profile, approvalSecret, opsVars, keepScrapesConsumer, mailSecrets, jobsSecrets, dataSecrets });
  return localData || profile === DATA_PROFILE ? withLocalData(generated, { stubUrl, serviceKey }) : generated;
}

/** The configs of a profile before the local-data overrides. */
function baseConfigs({ stubUrl, tmp, assetsDir, omitSiteSecrets, siteVars, profile, approvalSecret, opsVars, keepScrapesConsumer, mailSecrets, jobsSecrets, dataSecrets }) {
  const site = parseJsonc(readFileSync(path.join(SITE_DIR, 'wrangler.jsonc'), 'utf8'));
  delete site.$schema;
  site.main = path.resolve(SITE_DIR, site.main);
  site.assets = { ...site.assets, directory: assetsDir };
  site.vars = {
    ...site.vars,
    SUPABASE_URL: stubUrl,
    API_FORWARD_ORIGIN: stubUrl,
    ACCESS_TEAM_DOMAIN: stubUrl,
    ACCESS_AUD: 't2-aud',
    LEGACY_S3_RFQ_BUCKET: 't2-rfq',
    LEGACY_S3_ARTICLES_BUCKET: 't2-articles',
    R2_ACCOUNT_ID: 't2account',
    ...siteVars,
  };
  const siteSecrets = {};
  for (const name of site.secrets?.required ?? []) {
    if (omitSiteSecrets.includes(name)) continue;
    siteSecrets[name] = name === 'TURNSTILE_SECRET_KEY' ? TURNSTILE_TEST_SECRET
      : name === 'ACCESS_MACHINE_CLIENT_IDS' ? `${T2_COLLECTOR_CLIENT_ID}=collector,${T2_MCP_CLIENT_ID}=mcp`
        : DUMMY;
  }

  const ops = parseJsonc(readFileSync(path.join(OPS_DIR, 'wrangler.jsonc'), 'utf8'));
  delete ops.$schema;
  ops.main = path.resolve(OPS_DIR, ops.main);
  if (ops.alias) {
    ops.alias = Object.fromEntries(Object.entries(ops.alias).map(([name, target]) => [name, target.startsWith('.') ? path.resolve(OPS_DIR, target) : target]));
  }
  ops.vars = { ...ops.vars, SUPABASE_URL: stubUrl };
  const productionConsumers = ops.queues?.consumers ?? [];
  if (ops.queues) ops.queues = { ...ops.queues, consumers: undefined };
  for (const key of OPS_REMOTE_ONLY_KEYS) delete ops[key];
  for (const key of OPS_P5_STRIPPED_KEYS) delete ops[key];
  const opsSecrets = {};
  for (const name of ops.secrets?.required ?? []) opsSecrets[name] = DUMMY;

  if (profile === 'api') {
    return {
      profile,
      site: { dir: path.join(tmp, 'site'), config: site, devVars: siteSecrets },
      ops: { dir: path.join(tmp, 'ops'), config: ops, devVars: opsSecrets },
    };
  }

  if (profile === 'jobs') return jobsConfigs({ stubUrl, tmp, site, siteSecrets, ops, opsSecrets, productionConsumers, approvalSecret, opsVars, jobsSecrets });
  if (profile === DATA_PROFILE) {
    const jobs = jobsConfigs({ stubUrl, tmp, site, siteSecrets, ops, opsSecrets, productionConsumers, approvalSecret, opsVars, jobsSecrets });
    return dataConfigs(jobs, { stubUrl, tmp, mailSecrets, dataSecrets });
  }

  // ----- profile 'agents' -----
  ops.vars = {
    ...ops.vars,
    AGENT_STUBS: AGENT_STUBS_DEFAULT,
    AGENT_LLM_BASE_URL: `${stubUrl}/anthropic`,
    RESEND_API_BASE: `${stubUrl}/resend`,
    TELEGRAM_API_BASE: `${stubUrl}/telegram`,
    GMAIL_API_BASE: `${stubUrl}/gmail`,
    GOOGLE_TOKEN_URL: `${stubUrl}/oauth2/token`,
    ACCESS_TEAM_DOMAIN: stubUrl,
    MCP_ACCESS_AUD: 't2-aud-mcp',
    ...opsVars,
  };
  const consumers = productionConsumers.filter((c) => AGENT_PROFILE_CONSUMERS.includes(c.queue) || (c.queue === 'scrapes' && keepScrapesConsumer));
  if (ops.queues) ops.queues = { ...ops.queues, consumers };
  ops.secrets = { ...ops.secrets, required: [...(ops.secrets?.required ?? []), ...AGENT_SECRET_NAMES.filter((n) => !(ops.secrets?.required ?? []).includes(n))] };
  for (const name of AGENT_SECRET_NAMES) opsSecrets[name] = DUMMY;
  opsSecrets.CAD_UNFOLD_URL = stubUrl;
  opsSecrets.AGENT_APPROVAL_SECRET = approvalSecret;

  if (!omitSiteSecrets.includes('AGENT_APPROVAL_SECRET')) {
    site.secrets = { ...site.secrets, required: [...(site.secrets?.required ?? []), 'AGENT_APPROVAL_SECRET'] };
    siteSecrets.AGENT_APPROVAL_SECRET = approvalSecret;
  }

  return {
    profile,
    site: { dir: path.join(tmp, 'site'), config: site, devVars: siteSecrets },
    ops: { dir: path.join(tmp, 'ops'), config: ops, devVars: opsSecrets },
    mail: mailConfig({ stubUrl, tmp, mailSecrets }),
  };
}

/** The generated configs of the profile 'jobs' (from the profile 'api' configs; see the header). */
function jobsConfigs({ stubUrl, tmp, site, siteSecrets, ops, opsSecrets, productionConsumers, approvalSecret, opsVars, jobsSecrets }) {
  const stubHost = new URL(stubUrl);
  for (const key of JOBS_STRIPPED_KEYS) delete ops[key];
  ops.vars = {
    ...ops.vars,
    AGENT_STUBS: AGENT_STUBS_DEFAULT,
    AGENT_LLM_BASE_URL: `${stubUrl}/anthropic`,
    RESEND_API_BASE: `${stubUrl}/resend`,
    TELEGRAM_API_BASE: `${stubUrl}/telegram`,
    GMAIL_API_BASE: `${stubUrl}/gmail`,
    GOOGLE_TOKEN_URL: `${stubUrl}/oauth2/token`,
    ACCESS_TEAM_DOMAIN: stubUrl,
    MCP_ACCESS_AUD: 't2-aud-mcp',
    ...Object.fromEntries(Object.entries(JOBS_STUB_VARS).map(([name, suffix]) => [name, `${stubUrl}${suffix}`])),
    CAD_INPUT_HOSTS: [stubHost.hostname, stubHost.host].join(','),
    ...opsVars,
  };
  const consumers = productionConsumers.filter((c) => JOBS_PROFILE_CONSUMERS.includes(c.queue));
  if (ops.queues) ops.queues = { ...ops.queues, consumers };
  const required = ops.secrets?.required ?? [];
  const extra = [...AGENT_SECRET_NAMES, ...JOBS_SECRET_NAMES].filter((n) => !required.includes(n));
  ops.secrets = { ...ops.secrets, required: [...required, ...extra] };
  for (const name of AGENT_SECRET_NAMES) opsSecrets[name] = DUMMY;
  opsSecrets.CAD_UNFOLD_URL = stubUrl;
  opsSecrets.AGENT_APPROVAL_SECRET = approvalSecret;
  for (const name of JOBS_SECRET_NAMES) opsSecrets[name] = jobsSecrets[name] ?? DUMMY;
  const siteRequired = site.secrets?.required ?? [];
  site.secrets = { ...site.secrets, required: [...siteRequired, ...JOBS_SITE_SECRET_NAMES.filter((n) => !siteRequired.includes(n))] };
  siteSecrets.AGENT_APPROVAL_SECRET = approvalSecret;
  siteSecrets.CAD_COMPAT_TOKEN = jobsSecrets.CAD_COMPAT_TOKEN ?? DUMMY;
  return {
    profile: 'jobs',
    site: { dir: path.join(tmp, 'site'), config: site, devVars: siteSecrets },
    ops: { dir: path.join(tmp, 'ops'), config: ops, devVars: opsSecrets },
  };
}

/** The mail Worker's generated config (profiles 'agents' and 'data'). */
function mailConfig({ stubUrl, tmp, mailSecrets }) {
  const mail = parseJsonc(readFileSync(path.join(MAIL_DIR, 'wrangler.jsonc'), 'utf8'));
  delete mail.$schema;
  mail.main = path.resolve(MAIL_DIR, mail.main);
  mail.vars = { ...mail.vars, SUPABASE_URL: stubUrl };
  mail.secrets = { ...mail.secrets, required: [...(mail.secrets?.required ?? []), ...Object.keys(mailSecrets)] };
  const mailDevVars = {};
  for (const name of mail.secrets.required) mailDevVars[name] = mailSecrets[name] ?? DUMMY;
  return { dir: path.join(tmp, 'mail'), config: mail, devVars: mailDevVars };
}

/** The configs of the profile 'data': the profile 'jobs' configs, the mail Worker and AUTH_JWT_SECRET on site and ops. */
function dataConfigs(jobs, { stubUrl, tmp, mailSecrets, dataSecrets }) {
  for (const part of [jobs.site, jobs.ops]) {
    const required = part.config.secrets?.required ?? [];
    part.config.secrets = { ...part.config.secrets, required: [...required, ...DATA_SECRET_NAMES.filter((n) => !required.includes(n))] };
    for (const name of DATA_SECRET_NAMES) part.devVars[name] = dataSecrets[name] ?? DUMMY;
  }
  const extraHosts = String(jobs.ops.config.vars?.AUTH_REDIRECT_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  for (const host of ['127.0.0.1', 'localhost']) if (!extraHosts.includes(host)) extraHosts.push(host);
  jobs.ops.config.vars = { ...jobs.ops.config.vars, AUTH_REDIRECT_HOSTS: extraHosts.join(',') };
  return { ...jobs, profile: DATA_PROFILE, mail: mailConfig({ stubUrl, tmp, mailSecrets }) };
}

/**
 * The local-data overrides of every generated config (see the header): D1 and R2 bindings, the in-process
 * SUPABASE_URL, the two T2-only data vars and the run's in-process service key.
 */
export function withLocalData(generated, { stubUrl, serviceKey = DUMMY }) {
  for (const key of ['site', 'ops', 'mail']) {
    const part = generated[key];
    if (!part) continue;
    const config = part.config;
    config.d1_databases = [{
      binding: 'DB',
      database_name: 'microns-db',
      database_id: T2_D1_DATABASE_ID,
      ...(key === 'ops' ? { migrations_dir: path.join(OPS_DIR, 'migrations') } : {}),
    }];
    if (key !== 'mail') {
      const buckets = (config.r2_buckets ?? []).filter((b) => b.binding !== 'STORAGE_FILES');
      config.r2_buckets = [...buckets, { binding: 'STORAGE_FILES', bucket_name: 'microns-storage' }];
    }
    config.vars = { ...config.vars, SUPABASE_URL: INTERNAL_DATA_ORIGIN, T2_DATA_STUB_URL: stubUrl, T2_DATA_ADMIN: '1' };
    if ((config.secrets?.required ?? []).includes('SUPABASE_SERVICE_ROLE_KEY')) part.devVars.SUPABASE_SERVICE_ROLE_KEY = serviceKey;
  }
  return { ...generated, localData: true };
}

/** The entry module of the ops Worker when it is the primary under localData: /__t2/data reaches the data-plane app. */
function opsT2Entry(opsMain) {
  const main = JSON.stringify(opsMain);
  const app = JSON.stringify(path.join(OPS_DIR, 'src', 'data-plane', 'app.ts'));
  return [
    '// Generated by workers/site/test/integration/harness.mjs (T2 only, never deployed).',
    `export * from ${main};`,
    `import worker from ${main};`,
    `import { handleDataPlane } from ${app};`,
    'export default {',
    '  ...worker,',
    '  async fetch(request, env, ctx) {',
    "    if (new URL(request.url).pathname === '/__t2/data') return handleDataPlane(request, env, ctx);",
    '    return worker.fetch(request, env, ctx);',
    '  },',
    '};',
    '',
  ].join('\n');
}

/** Applies workers/ops/migrations to the local D1 database of the run before the Workers start. */
async function applyMigrations({ wrangler, opsDir, persistTo, logFile }) {
  const args = ['d1', 'migrations', 'apply', 'microns-db', '--local', '--persist-to', persistTo, '-c', path.join(opsDir, 'wrangler.jsonc')];
  const child = spawn(wrangler, args, {
    cwd: opsDir,
    env: { ...process.env, NO_PROXY: noProxyFor(process.env), no_proxy: noProxyFor(process.env), WRANGLER_SEND_METRICS: 'false', CI: process.env.CI ?? '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const code = await new Promise((resolve) => child.once('exit', resolve));
  writeFileSync(logFile, plain(output));
  if (code !== 0) throw new Error(`wrangler d1 migrations apply exited with ${code} (log: ${logFile})\n${plain(output).split('\n').slice(-20).join('\n')}`);
}

/** Random test values of the profile 'jobs' secrets (hex, URL-safe; never real values). */
export function jobsSecretValues() {
  return {
    INDEXNOW_KEY: randomBytes(16).toString('hex'),
    XOMETRY_TOKEN: `t2-xometry-${randomBytes(12).toString('hex')}`,
    CAD_COMPAT_TOKEN: randomBytes(24).toString('hex'),
  };
}

/** Strips ANSI colour codes from wrangler's output. */
function plain(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

/**
 * Names listed as hidden values per Worker in wrangler's binding tables ("<worker> has access to the following
 * bindings:" followed by rows such as `env.NAME ("(hidden)")`).
 */
export function hiddenBindingsByWorker(log) {
  const out = new Map();
  let current = null;
  for (const line of plain(log).split('\n')) {
    const head = /^(\S+) has access to the following bindings:/.exec(line);
    if (head) {
      current = head[1];
      if (!out.has(current)) out.set(current, new Set());
      continue;
    }
    if (current && line.trim() === '') {
      current = null;
      continue;
    }
    const row = /^env\.([A-Za-z0-9_]+) \("\(hidden\)"\)/.exec(line.trim());
    if (current && row) out.get(current).add(row[1]);
  }
  return out;
}

/** Names of each generated secrets.required that wrangler did not report as loaded for its Worker. */
export function missingSecretBindings(generated, log) {
  const seen = hiddenBindingsByWorker(log);
  const missing = [];
  for (const part of [generated.site, generated.ops, generated.mail].filter(Boolean)) {
    const name = part.config.name;
    for (const secret of part.config.secrets?.required ?? []) {
      if (!seen.get(name)?.has(secret)) missing.push(`${name}: ${secret}`);
    }
  }
  return missing;
}

function writeConfigs(generated) {
  for (const part of [generated.site, generated.ops, generated.mail].filter(Boolean)) {
    mkdirSync(part.dir, { recursive: true });
    writeFileSync(path.join(part.dir, 'wrangler.jsonc'), `${JSON.stringify(part.config, null, 2)}\n`);
    writeFileSync(path.join(part.dir, '.dev.vars'), devVars(part.devVars));
  }
}

function assetsDirectory(tmp) {
  const dist = path.join(REPO_ROOT, 'dist');
  if (existsSync(path.join(dist, 'index.html'))) return dist;
  const dir = path.join(tmp, 'assets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), '<!doctype html><html><head><title>T2</title></head><body><div id="root"></div></body></html>\n');
  return dir;
}

function noProxyFor(env) {
  const list = new Set(String(env.NO_PROXY ?? env.no_proxy ?? '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const host of ['127.0.0.1', 'localhost', '::1']) list.add(host);
  return [...list].join(',');
}

async function waitUntilReady(siteUrl, child, logFile, primary = 'site') {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let last = 'no answer yet';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`wrangler dev exited with ${child.exitCode} before it was ready (log: ${logFile})`);
    try {
      // Site primary: OPTIONS on an ops endpoint is answered by the ops handler itself: 200 proves site, OPS binding
      // and ops. Ops primary: its default fetch answers any non-MCP host with 404 and no body.
      const res = primary === 'ops'
        ? await fetch(`${siteUrl}/`, { signal: AbortSignal.timeout(5_000) })
        : await fetch(`${siteUrl}/api/gsc`, { method: 'OPTIONS', signal: AbortSignal.timeout(5_000) });
      last = `status ${res.status}`;
      const text = await res.text();
      if (primary === 'ops' ? res.status === 404 && text === '' : res.status === 200) return;
    } catch (err) {
      last = String(err?.cause?.code ?? err?.message ?? err);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`wrangler dev did not become ready within ${READY_TIMEOUT_MS / 1000} s (${last}; log: ${logFile})`);
}

/**
 * Starts the stub and both Workers. Options: omitSiteSecrets (names left out of the generated site .dev.vars),
 * siteVars (extra var overrides), publish (write urls.json and set the T2_* variables; default true).
 */
export async function startHarness({
  omitSiteSecrets = [],
  siteVars = {},
  publish = true,
  quiet = false,
  profile = process.env.T2_PROFILE || 'api',
  primary = 'site',
  opsVars = {},
  keepScrapesConsumer = false,
  mailSecrets = {},
} = {}) {
  if (!knownProfile(profile)) throw new Error(`unknown T2 profile ${profile}`);
  if (primary !== 'site' && primary !== 'ops') throw new Error(`primary must be 'site' or 'ops'`);
  if (primary === 'ops' && profile !== 'agents') throw new Error("primary 'ops' needs the profile 'agents'");
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'microns-t2-'));
  const withJobs = profile === 'jobs' || profile === DATA_PROFILE;
  const modules = profile === 'agents' ? await agentStubModules() : withJobs ? [...(await agentStubModules()), ...(await jobsStubModules())] : [];
  const stub = await startStub({ modules });
  const approvalSecret = profile === 'agents' || withJobs ? randomBytes(32).toString('hex') : undefined;
  const jobsSecrets = withJobs ? jobsSecretValues() : {};
  const serviceKey = randomBytes(32).toString('hex');
  const dataSecrets = profile === DATA_PROFILE ? { AUTH_JWT_SECRET: randomBytes(32).toString('hex') } : {};
  const generated = generateConfigs({
    stubUrl: stub.url, tmp, assetsDir: assetsDirectory(tmp), omitSiteSecrets, siteVars, profile, approvalSecret, opsVars, keepScrapesConsumer,
    mailSecrets, jobsSecrets, localData: true, serviceKey, dataSecrets,
  });
  if (primary === 'ops') {
    const entry = path.join(generated.ops.dir, 't2-entry.mjs');
    mkdirSync(generated.ops.dir, { recursive: true });
    writeFileSync(entry, opsT2Entry(generated.ops.config.main));
    generated.ops.config.main = entry;
  }
  writeConfigs(generated);
  const order = primary === 'ops' ? [generated.ops, generated.site, generated.mail] : [generated.site, generated.ops, generated.mail];
  const wranglerBin = path.join(SITE_DIR, 'node_modules', '.bin', 'wrangler');
  if (!existsSync(wranglerBin)) throw new Error('wrangler is not installed in workers/site (npm --prefix workers/site ci)');
  try {
    await applyMigrations({ wrangler: wranglerBin, opsDir: generated.ops.dir, persistTo: path.join(tmp, 'state'), logFile: path.join(tmp, 'migrations.log') });
  } catch (err) {
    await stub.close();
    throw err;
  }

  const port = await freePort();
  const inspectorPort = await freePort();
  const siteUrl = `http://127.0.0.1:${port}`;
  const wrangler = wranglerBin;
  const logFile = path.join(tmp, 'wrangler.log');
  const log = createWriteStream(logFile);
  const args = [
    'dev',
    ...order.filter(Boolean).flatMap((part) => ['-c', path.join(part.dir, 'wrangler.jsonc')]),
    '--local',
    '--persist-to', path.join(tmp, 'state'),
    '--ip', '127.0.0.1',
    '--port', String(port),
    '--inspector-port', String(inspectorPort),
    '--show-interactive-dev-session=false',
  ];
  const child = spawn(wrangler, args, {
    cwd: order[0].dir,
    env: {
      ...process.env,
      NO_PROXY: noProxyFor(process.env),
      no_proxy: noProxyFor(process.env),
      WRANGLER_SEND_METRICS: 'false',
      CI: process.env.CI ?? '1',
      // A dev registry of this instance: the Local Explorer resolves ?worker=<name> through it, and the shared
      // default would let a cron or a queue message reach a Worker of another wrangler session on this machine.
      WRANGLER_REGISTRY_PATH: process.env.WRANGLER_REGISTRY_PATH || path.join(tmp, 'registry'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);

  let stopped = false;
  // Kept for inspection after a failed start, or always with T2_KEEP_TMP=1.
  let keepTmp = process.env.T2_KEEP_TMP === '1';
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    if (child.exitCode === null) {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      try {
        if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM');
        else child.kill('SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
      const timer = setTimeout(() => {
        try {
          if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
          else child.kill('SIGKILL');
        } catch { /* already gone */ }
      }, 5_000);
      await exited;
      clearTimeout(timer);
    }
    await stub.close();
    log.end();
    if (publish) rmSync(urlsFile(profile), { force: true });
    if (!keepTmp) rmSync(tmp, { recursive: true, force: true });
  };

  try {
    await waitUntilReady(siteUrl, child, logFile, primary);
    if (profile !== 'api') {
      const missing = missingSecretBindings(generated, readFileSync(logFile, 'utf8'));
      if (missing.length) throw new Error(`secrets not loaded by wrangler: ${missing.join(', ')}`);
    }
  } catch (err) {
    const tail = existsSync(logFile) ? readFileSync(logFile, 'utf8').split('\n').slice(-40).join('\n') : '';
    keepTmp = true;
    await stop();
    throw new Error(`${err.message}\n--- wrangler log (last lines) ---\n${tail}`);
  }

  stub.setDataAdmin(`${siteUrl}/__t2/data`);

  const urls = profile === 'api'
    ? { site: siteUrl, stub: stub.url, tmp }
    : {
      profile,
      primary,
      site: primary === 'site' ? siteUrl : null,
      ops: primary === 'ops' ? siteUrl : null,
      stub: stub.url,
      tmp,
      explorer: `${siteUrl}/cdn-cgi/local/explorer/api`,
      approvalSecret,
      configs: Object.fromEntries(['site', 'ops', 'mail'].filter((k) => generated[k]).map((k) => [k, path.join(generated[k].dir, 'wrangler.jsonc')])),
      state: path.join(tmp, 'state'),
      ...(withJobs ? { indexnowKey: jobsSecrets.INDEXNOW_KEY, xometryToken: jobsSecrets.XOMETRY_TOKEN, cadCompatToken: jobsSecrets.CAD_COMPAT_TOKEN } : {}),
    };
  if (publish) {
    const file = urlsFile(profile);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(urls, null, 2)}\n`);
    if (profile === 'api' || primary === 'site') process.env.T2_SITE_URL = siteUrl;
    if (primary === 'ops') process.env.T2_OPS_URL = siteUrl;
    process.env.T2_STUB_URL = stub.url;
    process.env.T2_TMP = tmp;
    process.env.T2_COLLECTOR_CLIENT_ID = T2_COLLECTOR_CLIENT_ID;
    if (profile !== 'api') {
      process.env.T2_PROFILE = profile;
      process.env.T2_EXPLORER_URL = urls.explorer;
      process.env.T2_APPROVAL_SECRET = approvalSecret;
    }
    if (withJobs) {
      process.env.T2_INDEXNOW_KEY = jobsSecrets.INDEXNOW_KEY;
      process.env.T2_XOMETRY_TOKEN = jobsSecrets.XOMETRY_TOKEN;
      process.env.T2_CAD_COMPAT_TOKEN = jobsSecrets.CAD_COMPAT_TOKEN;
    }
  }
  if (!quiet) console.log(`[t2] ${profile} ${primary} ${siteUrl}  stub ${stub.url}  tmp ${tmp}`);
  return { ...urls, url: siteUrl, stub, logFile, stop };
}

/** Polls urls.json until a harness has published its URLs (max `timeoutMs`). */
export async function waitForUrls(timeoutMs = READY_TIMEOUT_MS, profile = 'api') {
  const deadline = Date.now() + timeoutMs;
  const file = urlsFile(profile);
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      try {
        return JSON.parse(readFileSync(file, 'utf8'));
      } catch { /* being written */ }
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return null;
}

async function cli(command, rest = []) {
  const at = rest.indexOf('--profile');
  const profile = at >= 0 ? rest[at + 1] : process.env.T2_PROFILE || 'api';
  if (command === 'wait') {
    const urls = await waitForUrls(READY_TIMEOUT_MS, profile);
    if (!urls) {
      console.error(`[t2] no harness published ${path.relative(process.cwd(), urlsFile(profile))} within ${READY_TIMEOUT_MS / 1000} s`);
      process.exit(1);
    }
    console.log(urls.site ?? urls.ops);
    return;
  }
  if (command === 'up') {
    const harness = await startHarness({ profile });
    const shutdown = async () => {
      await harness.stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    console.log('[t2] running; Ctrl-C stops the harness');
    return;
  }
  console.error('usage: node test/integration/harness.mjs up|wait [--profile api|agents|jobs|data]');
  process.exit(2);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  cli(process.argv[2], process.argv.slice(3)).catch((err) => {
    console.error(`[t2] ${err.message}`);
    process.exit(1);
  });
}
