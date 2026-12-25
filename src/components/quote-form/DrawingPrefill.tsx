// The drawing of the free drawing check in the quote form (roadmap WP 10.1): one part with the file and, as suggestions
// the visitor can change, the values that were read with confidence. Mounted only when a drawing was taken along.
import { useEffect, useRef } from 'react';
import { useFormikContext } from 'formik';
import { useTranslation } from 'react-i18next';
import { takeCheckedDrawing } from './drawingVisit';
import { emptyPart, gradeFromText, renumberParts, type Translate } from './quoteOptions';
import type { FormValues } from './types';

export default function DrawingPrefill() {
  const { values, setFieldValue } = useFormikContext<FormValues>();
  const { t } = useTranslation();
  const latest = useRef(values);
  latest.current = values;

  useEffect(() => {
    const d = takeCheckedDrawing();
    if (!d) return;
    const p = d.check?.prefill;
    const part = emptyPart('', {
      uid: `check-${Date.now()}`,
      files: [d.file],
      comments: d.check?.comment ?? '',
      ...(p?.quantity ? { quantity: p.quantity } : {}),
      ...(p?.thickness_mm ? { thickness: String(p.thickness_mm) } : {}),
      ...(p?.tolerance ? { tolerance: p.tolerance } : {}),
      ...(gradeFromText(p?.material ?? '') ?? {}),
    });
    void setFieldValue('parts', renumberParts(t as unknown as Translate, [...latest.current.parts, part]));
    // Once: the drawing is taken when the form opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
