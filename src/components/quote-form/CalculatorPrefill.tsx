// Values of a calculator in the quote form (roadmap WP 7.6): /{lang}/<quote>?calc=<tool>&<field>=<value>. Adds one part
// with them, once, and removes them from the address. Mounted only when the address has them; lazy, so the quote page
// of everybody else loads nothing. A tool that is not live, or a value out of range, adds nothing.
import { useEffect, useRef } from 'react';
import { useFormikContext } from 'formik';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { loadToolDef } from '@/lib/toolDefs';
import { loadTools, loadToolsText } from '@/lib/tools';
import { CALC_PARAM, partFromValues, toolOfQuery, valuesFromQuery } from '@/lib/toolValues';
import { renumberParts, type Translate } from './quoteOptions';
import type { FormValues } from './types';

export default function CalculatorPrefill() {
  const { values, setFieldValue } = useFormikContext<FormValues>();
  const { t } = useTranslation();
  const { lang: urlLang } = useParams<{ lang: string }>();
  const lang = urlLang ?? window.location.pathname.split('/')[1] ?? 'en';
  const latest = useRef(values);
  latest.current = values;
  const search = useRef(window.location.search);

  useEffect(() => {
    let on = true;
    void (async () => {
      const tools = await loadTools();
      const id = toolOfQuery(search.current);
      const def = id && tools.live.includes(id) ? await loadToolDef(id) : null;
      const calc = def && valuesFromQuery(def, search.current, tools.rates);
      const text = calc ? await loadToolsText(lang) : null;
      if (!on) return;
      const url = new URL(window.location.href);
      for (const key of [...new URLSearchParams(search.current).keys()]) if (key === CALC_PARAM || (calc && key in calc)) url.searchParams.delete(key);
      window.history.replaceState(window.history.state, '', url);
      if (!def || !calc || !text) return;
      const part = partFromValues(def, calc, tools.rates, text, lang);
      void setFieldValue('parts', renumberParts(t as unknown as Translate, [...latest.current.parts, { ...part, uid: `calc-${Date.now()}` }]));
    })().catch(() => { /* the form works without the values */ });
    return () => { on = false; };
    // Once per page: the address is read when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
