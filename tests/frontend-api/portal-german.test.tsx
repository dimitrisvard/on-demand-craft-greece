// Step i18n-portal-dashboard: with the German catalogue (locale file plus the i18n fragments, as the lead merges
// them) a partner page and the shared part card show no English text. Globals: describe/it/expect.
import { createElement } from 'react';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { act, flush, render } from './helpers';
import PartnerFinancePage from '@/pages/partner/PartnerFinancePage';
import PartSpecsCard from '@/components/shared/PartSpecsCard';

function catalogue(lang: string): Record<string, string> {
  const root = process.cwd();
  const dict = JSON.parse(readFileSync(join(root, 'src/locales', lang, 'translation.json'), 'utf8')) as Record<string, string>;
  const dir = join(root, 'scripts/rebuild/i18n-fragments');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const frag = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, Record<string, string>>;
    for (const [k, v] of Object.entries(frag)) if (typeof v?.[lang] === 'string') dict[k] = v[lang];
  }
  return dict;
}

describe('signed-in pages in German', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({
      lng: 'de', fallbackLng: 'en', interpolation: { escapeValue: false }, react: { useSuspense: false },
      resources: { de: { translation: catalogue('de') }, en: { translation: catalogue('en') } },
    });
  });

  it('partner finance page', async () => {
    const view = await render(createElement(PartnerFinancePage));
    await act(async () => { await flush(); });
    const text = view.container.textContent ?? '';
    expect(text).toContain('Finanzen');
    expect(text).toContain('Vorauszahlungen');
    expect(text).toContain('Noch nicht bezahlt');
    expect(text).toContain('Saldo');
    expect(text).toContain('Nach Datum filtern');
    expect(text).toMatch(/0,00\s€/);
    expect(text).not.toMatch(/Balance|Prepayments|Not paid|Order ID|Date Filter|No financial/);
    expect(view.container.querySelector('input')?.getAttribute('placeholder')).toBe('Nach Auftrags- oder Rechnungsnummer suchen');
    view.unmount();
  });

  it('part card', async () => {
    const view = await render(createElement(PartSpecsCard, {
      index: 0, currency: 'EUR', onView3D: () => undefined,
      part: { quantity: 20, unit_price: 18.9, total_price: 378, process: 'cnc-milling', material: 'EN AW-6082-T6', tolerance: 'ISO 2768-m', needsBending: true, fileCount: 2 },
    }));
    await act(async () => { await flush(); });
    const text = view.container.textContent ?? '';
    expect(text).toContain('Teil 1');
    expect(text).toContain('CNC-Bearbeitung');
    expect(text).toContain('Menge: 20');
    expect(text).toContain('Dateien: 2');
    expect(text).toContain('Werkstoff');
    expect(text).toContain('EN AW-6082-T6'); // grades and standards stay as they are
    expect(text).toContain('ISO 2768-m');
    expect(text).toContain('Ja, das Teil wird gebogen');
    expect(text).toContain('3D-Modell ansehen');
    expect(text).toMatch(/378,00\s€/);
    expect(text).not.toMatch(/Qty|Process|Material\b|Tolerance|Bending|View 3D/);
    view.unmount();
  });
});
