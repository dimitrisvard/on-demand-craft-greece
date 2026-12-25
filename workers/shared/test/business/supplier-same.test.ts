// The hint that two supplier enquiries may come from one company (roadmap WP 9.5).

import { describe, expect, it } from 'vitest';
import { companyDomains, sameCompany, type CompanyEntry } from '../../src/business/supplier-same';

describe('companyDomains', () => {
  it.each<[string, string | null, string[]]>([
    ['info@mueller-cnc.example', 'https://www.mueller.example/de', ['mueller-cnc.example', 'mueller.example']],
    ['a@mail.muster.example', 'https://muster.example', ['muster.example']],
    ['a@gmail.com', null, []], ['a@gmail.com', 'no address', []],
    ['a@gmail.com', 'https://www.facebook.com/a', []], ['a@gmail.com', 'https://www.linkedin.com/company/a', []], ['a@gmail.com', 'https://instagram.com/a', []],
    ['a@gmail.com', 'https://sites.google.com/view/a', []], ['a@gmail.com', 'https://a.wixsite.com/site', []], ['a@gmail.com', 'https://a.wordpress.com', []],
    ['a@gmail.com', 'https://a.blogspot.de', []], ['a@gmail.com', 'https://a.webnode.cz', []], ['a@gmail.com', 'https://a.business.site', []],
    ['a@gmail.com', 'https://www.xometry.com/a', []], ['a@gmail.com', 'https://facebook-metall.example', ['facebook-metall.example']],
  ])('%s %s', (email, website, domains) => expect(companyDomains(email, website)).toEqual(domains));
});

it('sameCompany: address and website both count, partners come first, only what was asked for', () => {
  const e = (id: string, email: string, website: string | null = null, partner = false): CompanyEntry => ({ id, company: id.toUpperCase(), email, website, partner });
  const all = [e('a', 'info@mueller-cnc.example', 'https://mueller.example'), e('b', 'sales@mueller.example'), e('c', 'x@mueller-cnc.example', 'https://mueller.example', true), e('d', 'd@gmail.com', 'https://facebook.com/d'), e('f', 'f@gmail.com', 'https://facebook.com/f')];
  const same = sameCompany(all, new Set(['a', 'b', 'd', 'f']));
  expect(same.get('a')).toEqual([{ company: 'C', partner: true, domain: 'mueller-cnc.example' }, { company: 'B', partner: false, domain: 'mueller.example' }]);
  expect(same.get('b')?.map((s) => s.company)).toEqual(['C', 'A']);
  expect([...same.keys()]).toEqual(['a', 'b']);
});
