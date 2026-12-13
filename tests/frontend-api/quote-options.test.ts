// Quote form v2 (rebuild step p5-quote-design): choices filtered by process and material, visible labels instead
// of raw values, validation per step (company, VAT, phone and address optional) and the local draft (no files, no
// consent). Pure logic, no DOM.
import {
  materialsForProcess, gradesFor, materialFits, finishesFor, processLabel, materialLabel, gradeLabel, finishLabel,
  toleranceLabel, speedLabel, speedHint, suggestProcess, emptyPart, fieldId, serializeDraft, parseDraft, draftHasContent,
  DEFAULT_TOLERANCE, METAL_3D_PRINTING, type Translate,
} from '@/components/quote-form/quoteOptions';
import { buildSchemas, errorsFromYup } from '@/components/quote-form/validation';
import { materialOptions } from '@/components/quote-form/constants/materialOptions';
import type { FormValues } from '@/components/quote-form/types';

const t: Translate = (_k, d, o) => (o ? d.replace(/\{\{(\w+)\}\}/g, (_m, n) => String(o[n])) : d);

const base: FormValues = {
  companyName: '', vatId: '',
  address: { street: '', city: '', zipCode: '', country: '' },
  contact: { firstName: '', lastName: '', position: '', email: '', phone: '', mobile: '' },
  parts: [], generalNotes: '', internalRequestNumber: '',
  delivery: { speed: 'standard', maxDeliveryDate: '', latestOfferDate: '' },
  termsAccepted: false, captchaToken: '',
};

describe('materials follow the process', () => {
  it('3D printing offers no aluminium, brass, steel or other machining metals', () => {
    const list = materialsForProcess('3d-printing');
    for (const metal of ['aluminum', 'brass', 'steel', 'stainless-steel', 'copper', 'titanium']) expect(list).not.toContain(metal);
    expect(list).toContain('3dp-plastic');
    expect(list.includes('3dp-metal')).toBe(METAL_3D_PRINTING);
  });

  it('every process ends with "Not sure, recommend one"', () => {
    for (const p of ['cnc-milling', 'turning', 'sheet-metal', 'laser-cutting', '3d-printing', 'injection-molding', 'not-sure', '']) {
      expect(materialsForProcess(p).at(-1), p).toBe('not-sure');
    }
  });

  it('sheet processes offer sheet grades only; machining offers bar grades', () => {
    expect(gradesFor('steel', 'sheet-metal')).toEqual(expect.arrayContaining(['dc01', 'dx51d', '1.0038']));
    expect(gradesFor('steel', 'sheet-metal')).not.toContain('1.2379');
    expect(gradesFor('steel', 'cnc-milling')).not.toContain('dc01');
    expect(gradesFor('brass', 'laser-cutting')).toEqual(['cuzn37', 'not-sure']);
    expect(gradesFor('brass', 'turning')).toEqual(['ms58', 'not-sure']);
    expect(gradesFor('plastic', 'injection-molding')).not.toContain('ptfe');
    expect(materialsForProcess('injection-molding')).toEqual(['plastic', 'pom', 'not-sure']);
  });

  it('a material that no longer fits the new process is reset', () => {
    expect(materialFits('3d-printing', 'aluminum', '6061')).toBe(false);
    expect(materialFits('sheet-metal', 'steel', 'C45')).toBe(false);
    expect(materialFits('turning', 'steel', 'C45')).toBe(true);
    expect(materialFits('sheet-metal', '', '')).toBe(true);
  });

  it('every grade the form can store has an English admin label for the request payload', () => {
    for (const fam of materialOptions) {
      for (const process of ['cnc-milling', 'sheet-metal', 'injection-molding', '3d-printing', 'not-sure']) {
        for (const g of gradesFor(fam.value, process)) {
          if (g === 'any') continue;
          expect(fam.subtypes.map((s) => s.value), `${fam.value}/${g}`).toContain(g);
        }
      }
    }
  });

  it('finishes follow the material', () => {
    expect(finishesFor('aluminum')).toContain('anodizing');
    expect(finishesFor('steel')).not.toContain('anodizing');
    expect(finishesFor('stainless-steel')).toContain('passivating');
    expect(finishesFor('3dp-plastic')).not.toContain('powder-coating');
    expect(finishesFor('')).toContain('anodizing');
    for (const m of ['aluminum', 'plastic', '3dp-plastic', 'not-sure']) expect(finishesFor(m)[0]).toBe('none');
  });
});

describe('labels are human, never raw values', () => {
  it('maps the stored values the review step used to show raw', () => {
    expect(processLabel(t, 'sheet-metal')).toBe('Sheet metal (cut and bent)');
    expect(materialLabel(t, 'stainless-steel')).toBe('Stainless steel');
    expect(gradeLabel(t, 'stainless-steel', '304')).toBe('304 / 1.4301 / X5CrNi18-10');
    expect(speedLabel(t, 'standard')).toBe('Standard');
    expect(finishLabel(t, 'none')).toBe('No finish');
    expect(finishLabel(t, '')).toBe('No finish');
    expect(toleranceLabel(t, 'iso2768-m')).toBe('Standard, ISO 2768-m');
  });

  it('promises no days for any speed (lead times are not confirmed)', () => {
    for (const s of ['standard', 'express', 'urgent']) expect(speedHint(t, s)).not.toMatch(/\d|day|week/i);
  });

  it('new parts default to ISO 2768-m and no finish', () => {
    const p = emptyPart('Part 1');
    expect(p.tolerance).toBe(DEFAULT_TOLERANCE);
    expect(p.tolerance).toBe('iso2768-m');
    expect(p.surfaceTreatment).toBe('none');
  });

  it('suggests a process from the file type only where it is a fair guess', () => {
    expect(suggestProcess('plate.DXF')).toBe('laser-cutting');
    expect(suggestProcess('gear.stl')).toBe('3d-printing');
    expect(suggestProcess('housing.step')).toBe('');
    expect(fieldId('parts[0].material')).toBe('q-parts-0-material');
    expect(fieldId('contact.email')).toBe('q-contact-email');
  });
});

describe('validation per step', () => {
  const schemas = buildSchemas(t);

  it('contact step: e-mail, first and last name and country required; company, VAT, phone, address optional', async () => {
    const ok = { ...base, address: { ...base.address, country: 'Germany' }, contact: { ...base.contact, firstName: 'Ada', lastName: 'Example', email: 'ada@example.test' } };
    await expect(schemas.contact.validate(ok)).resolves.toBeTruthy();
    try {
      await schemas.contact.validate(base, { abortEarly: false });
      throw new Error('should fail');
    } catch (err) {
      const { paths, errors } = errorsFromYup(err as never);
      expect(paths.sort()).toEqual(['address.country', 'contact.email', 'contact.firstName', 'contact.lastName']);
      expect((errors as { contact: { email: string } }).contact.email).toMatch(/e-mail/);
    }
  });

  it('parts step: needs a part; sheet processes need a thickness; quantity at least 1', async () => {
    await expect(schemas.parts.validate(base)).rejects.toThrow(/at least one part/);
    const part = { ...emptyPart('Part 1'), process: 'sheet-metal', material: 'steel', materialSubtype: 'dc01' };
    await expect(schemas.parts.validate({ ...base, parts: [part] })).rejects.toThrow(/thickness/);
    await expect(schemas.parts.validate({ ...base, parts: [{ ...part, thickness: '2' }] })).resolves.toBeTruthy();
    await expect(schemas.parts.validate({ ...base, parts: [{ ...part, thickness: '2', quantity: 0 }] })).rejects.toThrow(/quantity/);
  });

  it('portal (skipContact): step 2 checks only the delivery, not the hidden contact fields', async () => {
    const portal = buildSchemas(t, { skipContact: true });
    const noLastName = { ...base, address: { ...base.address, country: 'GR' }, contact: { ...base.contact, firstName: 'Customer', email: 'c@example.test' } };
    await expect(portal.contact.validate(noLastName)).resolves.toBeTruthy();
    await expect(portal.contact.validate({ ...noLastName, delivery: { ...base.delivery, speed: '' } })).rejects.toThrow(/how fast/);
  });

  it('review step: consent required', async () => {
    await expect(schemas.review.validate(base)).rejects.toThrow(/privacy policy/);
    await expect(schemas.review.validate({ ...base, termsAccepted: true })).resolves.toBeTruthy();
  });
});

describe('local draft', () => {
  it('keeps values and file names, never files, consent or captcha', () => {
    const file = new File(['x'], 'bracket.step');
    const values: FormValues = {
      ...base, termsAccepted: true, captchaToken: 'tok', contact: { ...base.contact, email: 'ada@example.test' },
      parts: [{ ...emptyPart('Part 1'), files: [file], quantity: 10 }],
    };
    const raw = serializeDraft(values, 1_000);
    const stored = JSON.parse(raw);
    expect(stored.values.parts[0].files).toEqual([]);
    expect(stored.values.parts[0].draftFileNames).toEqual(['bracket.step']);
    expect(stored.values.termsAccepted).toBe(false);
    expect(stored.values.captchaToken).toBe('');
    const back = parseDraft(raw, base, 2_000)!;
    expect(back.contact.email).toBe('ada@example.test');
    expect(back.parts[0].quantity).toBe(10);
    expect(back.parts[0].files).toEqual([]);
    expect(back.termsAccepted).toBe(false);
  });

  it('ignores broken, old or foreign drafts', () => {
    expect(parseDraft(null, base, 0)).toBeNull();
    expect(parseDraft('{', base, 0)).toBeNull();
    expect(parseDraft(JSON.stringify({ v: 99, savedAt: 0, values: base }), base, 0)).toBeNull();
    expect(parseDraft(serializeDraft(base, 0), base, 31 * 24 * 3600 * 1000)).toBeNull();
  });

  it('saves only when something was entered', () => {
    expect(draftHasContent(base)).toBe(false);
    expect(draftHasContent({ ...base, contact: { ...base.contact, email: 'a@b.c' } })).toBe(true);
  });
});
