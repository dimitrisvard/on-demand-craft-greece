// HTML of the partner cost page (roadmap WP 4.1): one form for all lines, made for a phone first.
//
// Rules
//   - No script at all, so the page works everywhere and its Content-Security-Policy can forbid every script. Nothing
//     is loaded from another host.
//   - Every value (staff texts, what the partner typed) goes through esc(). The page gets PartnerContent only, so it
//     has nothing about the customer, a target price or a margin to show.
//   - A field with an error names it in words next to the field (aria-describedby), and the first one is linked from the
//     message on top. Inputs are 16px, so a phone does not zoom in; controls are at least 44px high.
//   - Pictures are shown at once. A PDF is shown in a frame on a wide screen; a phone gets the button only, because most
//     phone browsers do not draw a PDF inside a page.

import { LIMITS, PARTNER_LANGUAGES, type PartnerContent, type PartnerFile, type PartnerLine } from '../../../shared/src/business/partner-cost';
import { cannotField, costField, leadField, noteField, type FormErrors, type FormValues } from './form';
import { dayText, LANGUAGE_NAMES, partnerText, type PartnerTextKey } from './texts';

function esc(v: string | number): string {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

const CSS = `
:root{--ink:#0f172a;--text:#334155;--muted:#526077;--rule:#d7dee8;--blue:#0369a1;--red:#b91c1c;--paper:#f8fafc}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--text);font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;-webkit-text-size-adjust:100%}
.wrap{max-width:860px;margin:0 auto;padding:16px 16px 48px}
.top{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:20px}
.brand{font-weight:800;color:var(--ink);font-size:18px}
h1{margin:0 0 6px;font-size:26px;line-height:1.2;color:var(--ink);letter-spacing:-.01em;text-wrap:balance}
h2{margin:0;font-size:18px;line-height:1.3;color:var(--ink);overflow-wrap:anywhere}
p{margin:0 0 10px}
.meta{color:var(--muted);font-size:15px}
.box{background:#fff;border:1px solid var(--rule);border-radius:10px;padding:16px;margin:0 0 16px}
.msg{border-radius:10px;padding:12px 16px;margin:0 0 16px;border:1px solid}
.sample{background:#fffbeb;border-color:#fcd34d;color:#78350f}
.ok{background:#f0fdf4;border-color:#86efac;color:#14532d}
.bad{background:#fef2f2;border-color:#fca5a5;color:#7f1d1d}
.bad a{color:inherit}
.no{display:inline-block;min-width:26px;color:var(--muted);font-weight:600}
dl{display:grid;grid-template-columns:auto 1fr;gap:4px 16px;margin:12px 0;font-size:15px}
dt{color:var(--muted)}
dd{margin:0;color:var(--ink);overflow-wrap:anywhere;white-space:pre-line}
.files{display:grid;gap:12px;margin:14px 0}
.files img{display:block;width:100%;max-height:420px;object-fit:contain;background:#fff;border:1px solid var(--rule);border-radius:8px}
.files iframe{display:none;width:100%;height:460px;border:1px solid var(--rule);border-radius:8px;background:#fff}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 16px;border:1px solid var(--blue);border-radius:8px;color:var(--blue);background:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.links{display:flex;flex-wrap:wrap;gap:10px}
fieldset{position:relative;border:0;margin:16px 0 0;padding:16px 0 0;border-top:1px solid var(--rule);min-width:0}
legend{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
label{display:block;font-weight:600;color:var(--ink)}
.costs{display:grid;gap:12px}
.costs label span{font-weight:400;color:var(--text)}
input[type=text],textarea,select{width:100%;min-height:46px;margin-top:4px;padding:10px 12px;border:1px solid #7b8aa0;border-radius:8px;background:#fff;color:var(--ink);font:inherit;font-size:16px}
textarea{min-height:84px;resize:vertical}
input:focus-visible,textarea:focus-visible,select:focus-visible,.btn:focus-visible,button:focus-visible,a:focus-visible{outline:3px solid #7dd3fc;outline-offset:1px}
[aria-invalid=true]{border-color:var(--red)!important;border-width:2px!important}
.err{margin:6px 0 0;color:var(--red);font-size:15px;font-weight:600}
.row{margin-top:14px}
.check{display:flex;align-items:center;gap:12px;min-height:48px;margin-top:14px;cursor:pointer}
.check input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--blue)}
.line:has(.check input:checked) .asked{display:none}
.send{width:100%;min-height:52px;background:var(--blue);color:#fff;font-size:17px}
.lang{display:flex;align-items:flex-end;gap:8px}
.lang label{font-size:14px;font-weight:600}
.lang select{min-width:140px;min-height:44px;padding:8px 10px}
@media(min-width:700px){.wrap{padding-top:28px}.box{padding:24px}.costs{grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}.files iframe{display:block}.half{max-width:320px}.send{width:auto;min-width:260px}}
`;

export const PAGE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
});

export interface PageInput {
  /** Path of this page, without a query. */
  path: string;
  language: string;
  sample: boolean;
}

function shell(o: PageInput, title: string, body: string, languageChoice: boolean): string {
  const t = (key: PartnerTextKey) => esc(partnerText(o.language, key));
  const choice = languageChoice
    ? `<form class="lang" method="get" action="${esc(o.path)}"><div><label for="lang">${t('language')}</label><select id="lang" name="lang">${PARTNER_LANGUAGES.map((l) => `<option value="${l}"${l === o.language ? ' selected' : ''}>${esc(LANGUAGE_NAMES[l])}</option>`).join('')}</select></div><button class="btn" type="submit">OK</button></form>`
    : '';
  return `<!DOCTYPE html>
<html lang="${esc(o.language)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>${esc(title)} | Microns Hub</title><style>${CSS}</style></head>
<body><div class="wrap"><header class="top"><div class="brand">Microns Hub</div>${choice}</header><main>${o.sample ? `<p class="msg sample">${t('sample')}</p>` : ''}${body}</main></div></body></html>`;
}

function filesHtml(o: PageInput, files: readonly PartnerFile[], first: number, of: string): string {
  if (files.length === 0) return '';
  const shown: string[] = [];
  const links: string[] = [];
  files.forEach((f, i) => {
    const href = esc(`${o.path}/file/${first + i}`);
    const name = `${f.name}`;
    if (f.kind === 'image') shown.push(`<a href="${href}" target="_blank" rel="noopener"><img src="${href}" loading="lazy" alt="${esc(`${of}: ${name}`)}"></a>`);
    if (f.kind === 'pdf') shown.push(`<iframe src="${href}" loading="lazy" title="${esc(`${of}: ${name}`)}"></iframe>`);
    const text = partnerText(o.language, f.kind === 'other' ? 'download' : 'open_drawing');
    links.push(`<a class="btn" href="${href}"${f.kind === 'other' ? '' : ' target="_blank" rel="noopener"'}>${esc(text)} (${esc(name)})</a>`);
  });
  return `<div class="files">${shown.join('')}<div class="links">${links.join('')}</div></div>`;
}

function lineHtml(o: PageInput, line: PartnerLine, firstFile: number, values: FormValues, errors: FormErrors): string {
  const t = (key: PartnerTextKey, v?: Record<string, string | number>) => esc(partnerText(o.language, key, v));
  const no = line.line_no;
  const value = (field: string) => esc(values[field] ?? '');
  const mark = (field: string) => (errors[field] ? ` aria-invalid="true" aria-describedby="e_${field}"` : '');
  const error = (field: string) => (errors[field] ? `<p class="err" id="e_${field}">${t(errors[field] as PartnerTextKey)}</p>` : '');
  const process = line.process === 'sheet_metal' ? partnerText(o.language, 'process_sheet_metal') : line.process === 'cnc' ? partnerText(o.language, 'process_cnc') : '';
  const quantities = line.quantities.map((q) => q.toLocaleString('en-US', { useGrouping: false })).join(' / ');
  const facts: Array<[PartnerTextKey, string]> = [
    ['quantity', quantities],
    ['material', line.material],
    ['thickness', line.thickness],
    ['finish', line.finish],
    ['tolerance', line.tolerance],
    ['remark', line.note],
  ];
  const costs = line.quantities
    .map((q, i) => {
      const f = costField(no, i);
      return `<div><label for="${f}">${t('unit_cost')} <span>${t('for_quantity', { qty: q })}</span></label><input type="text" inputmode="decimal" autocomplete="off" maxlength="20" id="${f}" name="${f}" value="${value(f)}"${mark(f)}>${error(f)}</div>`;
    })
    .join('');
  return `<section class="box line"><h2><span class="no">${no}.</span> ${esc(line.name)}</h2>${process ? `<p class="meta">${esc(process)}</p>` : ''}
<dl>${facts.filter(([, v]) => v !== '').map(([k, v]) => `<dt>${t(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
${filesHtml(o, line.files, firstFile, line.name)}
<fieldset><legend>${no}. ${esc(line.name)}</legend>
<div class="asked"><div class="costs">${costs}</div>
<div class="row half"><label for="${leadField(no)}">${t('lead_time')}</label><input type="text" inputmode="numeric" autocomplete="off" maxlength="3" id="${leadField(no)}" name="${leadField(no)}" value="${value(leadField(no))}"${mark(leadField(no))}>${error(leadField(no))}</div></div>
<div class="row"><label for="${noteField(no)}">${t('note')}</label><textarea id="${noteField(no)}" name="${noteField(no)}" maxlength="${LIMITS.partnerNote}">${value(noteField(no))}</textarea></div>
<label class="check"><input type="checkbox" name="${cannotField(no)}" value="1"${values[cannotField(no)] === '1' ? ' checked' : ''}><span>${t('cannot_make')}</span></label>
</fieldset></section>`;
}

/** Files of the page in the order of their numbers in the address (1, 2, …): line by line, then the shared ones. */
export function pageFiles(content: PartnerContent): PartnerFile[] {
  return [...content.lines.flatMap((l) => l.files), ...content.files];
}

export function costPage(o: PageInput & {
  content: PartnerContent;
  expires_at: Date;
  values: FormValues;
  errors: FormErrors;
  /** thanks: just sent. answered: an answer is stored already. again: it could not be stored. */
  state: 'open' | 'thanks' | 'answered' | 'again';
}): string {
  const t = (key: PartnerTextKey, v?: Record<string, string | number>) => esc(partnerText(o.language, key, v));
  const firstError = Object.keys(o.errors)[0];
  let message = '';
  if (o.state === 'thanks') message = `<div class="msg ok" role="status"><p><strong>${t('thanks_title')}</strong></p>${t(o.sample ? 'thanks_sample' : 'thanks_text')}</div>`;
  else if (firstError) message = `<div class="msg bad" role="alert"><a href="#${firstError}">${t('err_summary')}</a></div>`;
  else if (o.state === 'again') message = `<div class="msg bad" role="alert">${t('err_again')}</div>`;
  let file = 1;
  const lines = o.content.lines
    .map((line) => {
      const html = lineHtml(o, line, file, o.values, o.errors);
      file += line.files.length;
      return html;
    })
    .join('');
  const shared = o.content.files.length ? `<section class="box"><h2>${t('shared_files')}</h2>${filesHtml(o, o.content.files, file, partnerText(o.language, 'shared_files'))}</section>` : '';
  // What to hand over with the parts, before the form: it is part of what the partner prices.
  const documents = o.content.documents?.length
    ? `<section class="box"><h2>${t('documents_title')}</h2><ul>${o.content.documents.map((k) => `<li>${t(`doc_${k}`)}</li>`).join('')}</ul><p class="meta">${t('documents_text')}</p></section>`
    : '';
  const body = `${message}<h1>${t('title')}</h1><p>${t('intro')}</p>
<p class="meta">${t('reference')}: <strong>${esc(o.content.reference)}</strong><br>${t('valid_until', { date: dayText(o.language, o.expires_at) })}</p>
<form method="post" action="${esc(`${o.path}?lang=${o.language}`)}" novalidate>${documents}${shared}${lines}
<button class="btn send" type="submit">${t(o.state === 'open' ? 'submit' : 'resubmit')}</button></form>`;
  return shell(o, partnerText(o.language, 'title'), body, true);
}

export function closedPage(o: PageInput): string {
  const t = (key: PartnerTextKey) => esc(partnerText(o.language, key));
  return shell(o, partnerText(o.language, 'closed_title'), `<div class="box"><h1>${t('closed_title')}</h1><p>${t('closed_text')}</p></div>`, false);
}
