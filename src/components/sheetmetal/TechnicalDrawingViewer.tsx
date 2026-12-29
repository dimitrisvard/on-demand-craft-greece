// The flat pattern of a STEP file in a dialog of the dashboard: the picture, the size of the blank, the bends, the DXF for
// cutting and the shop drawing PDF. The file is read once (src/lib/flatPattern); a new K-factor unfolds it again at once.
//
// Rules
//   - A DXF only when the pattern passed its check (pattern.check.ok) and belongs to the K-factor and the body on the screen.
//     A pattern that failed is shown as a picture, marked "Preview only, not for production", with the reason.
//   - A refusal shows its one sentence, and no picture.
//   - Two thicknesses (the model and what the customer entered) are said above everything else, and what a person has to check
//     stands above the buttons: whoever saves the DXF must have passed it.
//   - It fits from 360 px to 1920 px. The table of the bends scrolls in a box of its own, which the keyboard reaches too; the
//     dialog is a grid, so its one column must be allowed to be narrower than that table (minmax(0,1fr)). Closing it puts
//     the focus back on the button that opened it.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Download, FileText, Loader2, OctagonAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { INPUT, TABLE, TD, TH } from '@/components/dashboard/orders/opsStyles';
import { drawFlatPattern, FlatPatternError, type FlatDrawing } from '@/lib/flatPattern';
import type { StepMesh } from '@/lib/occt';
import { downloadManufacturingPdf, openStepFile, reasonAgainst, saveDxf, unfoldOptions, type PartInfo, type StoredFile } from '@/utils/serverManufacturingPdf';
import type { Bend, FlatPattern } from '../../../workers/shared/src/unfold';
import { knowsMaterial } from '../../../workers/shared/src/unfold/kfactor';
import { rounded } from '../../../workers/shared/src/business/measure';

export interface FlatPatternDialogProps {
  file: StoredFile;
  part: PartInfo;
  onClose: () => void;
}

/** The neutral line of a bend lies between its inside and the middle of the sheet. */
const K_MAX = 0.5;
/** While somebody types a number. */
const TYPING_MS = 200;
/** After this time the dialog says that the reading takes longer. */
const SLOW_MS = 6000;
const NEXT_STEP = 'Make the flat pattern in your CAD program, or ask the customer for it.';

const round = (n: number, digits = 2): string => String(rounded(n, digits));
const mm = (n: number): string => `${round(n)} mm`;

/** What the K-factor field says: a number, nothing (then the material decides), or something that is no K-factor. */
function kOf(text: string | null): number | undefined | 'wrong' {
  if (text === null || text.trim() === '') return undefined;
  const k = Number(text.replace(',', '.'));
  return k > 0 && k <= K_MAX ? k : 'wrong';
}

function Notice({ tone, title, children }: { tone: 'problem' | 'warn'; title: string; children?: ReactNode }) {
  const [box, icon] = tone === 'problem' ? ['border-mh-problem/40 bg-[#FEF2F2]', 'text-mh-problem'] : ['border-mh-warn/40 bg-[#FFFBEB]', 'text-mh-warn'];
  const Icon = tone === 'problem' ? OctagonAlert : AlertTriangle;
  return (
    <div role="alert" className={`flex min-w-0 gap-2.5 rounded-lg border p-3 text-sm text-mh-graphite ${box}`}>
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} aria-hidden="true" />
      <div className="min-w-0 space-y-1 break-words">
        <p className="m-0 font-bold">{title}</p>
        {children}
      </div>
    </div>
  );
}

/** A file with several bodies seldom names them, so the choice also gives the size of each. */
function bodyLabel(s: StepMesh, i: number): string {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let p = 0; p < s.positions.length; p++) {
    low[p % 3] = Math.min(low[p % 3], s.positions[p]);
    high[p % 3] = Math.max(high[p % 3], s.positions[p]);
  }
  return `${i + 1}. ${s.name || 'Body without a name'}, ${high.map((h, a) => round(h - low[a], 1)).join(' x ')} mm`;
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-mh-muted">{name}</dt>
      <dd className="m-0 break-words font-mono text-sm font-semibold tabular-nums text-mh-graphite">{children}</dd>
    </div>
  );
}

function BendTable({ bends }: { bends: Bend[] }) {
  const title = useId();
  return (
    <section className="min-w-0" aria-labelledby={title}>
      <h3 id={title} className="mb-2 mt-0 text-sm font-bold text-mh-graphite">Bends</h3>
      {/* A box that scrolls must be reachable with the keyboard. */}
      <div role="region" aria-labelledby={title} tabIndex={0} className="overflow-x-auto rounded-lg border border-mh-rule focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <table className={TABLE}>
          <thead>
            <tr>{['Bend', 'Direction', 'Angle', 'Inside radius', 'Length', 'Allowance', 'Deduction'].map((h) => <th key={h} scope="col" className={`${TH} !text-left`}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {bends.map((b) => (
              <tr key={b.number}>
                <td className={`${TD} font-mono`}>{b.number}</td>
                <td className={`${TD} whitespace-nowrap font-semibold ${b.direction === 'up' ? '!text-[#c0392b]' : '!text-[#2e6ea6]'}`}>{b.direction === 'up' ? 'Up' : 'Down'}</td>
                {[`${round(b.angle, 1)}°`, `${mm(b.innerRadius)}${b.conical ? ' (middle of the cone)' : ''}`, mm(b.length), mm(b.allowance), b.deduction === null ? 'none' : mm(b.deduction)].map((v, i) => (
                  <td key={i} className={`${TD} whitespace-nowrap font-mono tabular-nums`}>{v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Facts({ pattern }: { pattern: FlatPattern }) {
  const holes = pattern.contours.length - 1;
  return (
    <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-[1.7fr_1fr_1fr_1fr_1fr]">
      <Fact name="Blank">{round(pattern.width)} x {mm(pattern.height)}</Fact>
      <Fact name="Thickness">{mm(pattern.thickness)}</Fact>
      <Fact name="Cut-outs">{holes || 'none'}</Fact>
      <Fact name="Bends">{pattern.bends.length || 'none'}</Fact>
      <Fact name="Area">{round(pattern.area / 100, 1)} cm²</Fact>
    </dl>
  );
}

export function FlatPatternDialog({ file, part, onClose }: FlatPatternDialogProps) {
  const [solids, setSolids] = useState<StepMesh[] | null>(null);
  const [slow, setSlow] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [body, setBody] = useState(0);
  /** What the person typed; null as long as nobody touched the field. */
  const [typed, setTyped] = useState<string | null>(null);
  /** The browser holds text in the number field that is no number, and reports an empty one. */
  const [noNumber, setNoNumber] = useState(false);
  const [shown, setShown] = useState<{ drawing: FlatDrawing; of: string } | null>(null);
  const [defaultK, setDefaultK] = useState<number | null>(null);
  const [making, setMaking] = useState(false);
  const [pdfFailed, setPdfFailed] = useState<string | null>(null);
  const bodies = useMemo(() => (solids && solids.length > 1 ? solids.map(bodyLabel) : []), [solids]);
  const kField = useId(), kHint = useId(), bodyField = useId();
  /** The button that opened the dialog. The dialog cannot know it by itself, because the page only makes it when it is wanted. */
  const opener = useRef(document.activeElement as HTMLElement | null);

  const stem = file.file_name.replace(/\.[^.]+$/, '');
  const k = noNumber ? 'wrong' : kOf(typed);
  const wanted = `${body}:${k ?? ''}`;

  useEffect(() => {
    const stop = new AbortController();
    const late = setTimeout(() => setSlow(true), SLOW_MS);
    openStepFile(file, stop.signal).then(setSolids, (error: unknown) => {
      if (stop.signal.aborted) return;
      console.warn('Flat pattern:', error);
      setFailed(error instanceof FlatPatternError ? error.message : 'The file could not be opened. Reload the page and try again.');
    }).finally(() => clearTimeout(late));
    return () => { clearTimeout(late); stop.abort(); };
    // The dialog is made anew for each file.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!solids || k === 'wrong') return;
    let stale = false;
    const wait = setTimeout(async () => {
      const name = solids.length > 1 ? `${stem}, body ${body + 1}` : stem;
      const drawing = await drawFlatPattern([{ ...solids[body], name }], unfoldOptions(part, k));
      if (stale) return;
      setShown({ drawing, of: wanted });
      if (k === undefined && drawing.result.ok) setDefaultK(drawing.result.kFactor);
    }, typed === null ? 0 : TYPING_MS);
    return () => { stale = true; clearTimeout(wait); };
  }, [solids, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const result = shown?.drawing.result;
  const pattern = result?.ok ? result : null;
  const reason = result ? reasonAgainst(result) : null;
  /** The picture belongs to the values in the fields. */
  const upToDate = shown?.of === wanted;
  const fitToCut = pattern !== null && reason === null;
  const thickness = pattern && unfoldOptions(part).expectedThickness;
  const otherThickness = pattern?.warnings.find((w) => /mm thick, but .* was entered/.test(w));
  const notes = pattern?.warnings.filter((w) => w !== otherThickness) ?? [];

  const savePdf = async () => {
    if (!shown) return;
    setMaking(true);
    setPdfFailed(null);
    try {
      await downloadManufacturingPdf(file, part, shown.drawing);
    } catch (error) {
      setPdfFailed((error as Error).message);
    } finally {
      setMaking(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        className="max-h-[92dvh] max-w-5xl grid-cols-[minmax(0,1fr)] overflow-y-auto overflow-x-hidden p-4 sm:p-6"
        onCloseAutoFocus={(e) => { e.preventDefault(); opener.current?.focus(); }}
      >
        <DialogHeader className="min-w-0 pr-8 text-left">
          <DialogTitle className="break-words leading-snug">Flat pattern of {file.file_name}</DialogTitle>
          <DialogDescription>{part.material ? `${part.material}. ` : ''}The blank to cut before bending.</DialogDescription>
        </DialogHeader>

        {failed && <Notice tone="problem" title="There is no flat pattern."><p className="m-0">{failed}</p></Notice>}

        {!failed && !shown && (
          <div role="status" className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-mh-rule-strong px-4 py-12 text-center text-sm text-mh-muted">
            <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            {solids ? 'Unfolding the part.' : 'Reading the file.'}
            {slow && <span>This one takes longer. A part with many holes can need a minute or two.</span>}
          </div>
        )}

        {bodies.length > 0 && (
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={bodyField}>This file holds {bodies.length} bodies. Choose the one to unfold.</Label>
            <select id={bodyField} className={`${INPUT} block w-full max-w-md`} value={body} onChange={(e) => { setBody(Number(e.target.value)); setTyped(null); setNoNumber(false); }}>
              {bodies.map((label, i) => <option key={i} value={i}>{label}</option>)}
            </select>
          </div>
        )}

        {otherThickness && (
          <Notice tone="warn" title={`Check the thickness: ${mm(pattern!.thickness)} in the model, ${mm(thickness as number)} entered.`}>
            <p className="m-0">The flat pattern uses the model. Ask the customer which one is right before you cut.</p>
          </Notice>
        )}

        {result && result.ok === false && (
          <Notice tone="problem" title="There is no flat pattern of this part.">
            <p className="m-0">{result.message}</p>
            <p className="m-0">{NEXT_STEP}</p>
          </Notice>
        )}

        {pattern && reason && (
          <Notice tone="problem" title="Preview only, not for production">
            <p className="m-0">{reason}</p>
            <p className="m-0">There is no DXF of this part. {NEXT_STEP}</p>
          </Notice>
        )}

        {notes.length > 0 && (
          <Notice tone="warn" title="Check before you cut">
            <ul className="m-0 list-disc space-y-1 pl-4">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
          </Notice>
        )}

        {pattern && (
          <>
            <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
              {pattern.bends.length > 0 ? (
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor={kField}>K-factor</Label>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Input
                      id={kField} type="number" inputMode="decimal" min={0.01} max={K_MAX} step={0.01} className="w-24 font-mono"
                      value={typed ?? round(pattern.kFactor)} placeholder={defaultK === null ? undefined : round(defaultK)}
                      aria-describedby={kHint} aria-invalid={k === 'wrong'}
                      onChange={(e) => { setTyped(e.target.value); setNoNumber(e.target.validity?.badInput === true); }}
                    />
                    {typed !== null && defaultK !== null && k !== defaultK && k !== undefined && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => { setTyped(null); setNoNumber(false); }}>Back to {round(defaultK)}</Button>
                    )}
                    <span id={kHint} className={`text-xs ${k === 'wrong' ? 'font-semibold text-mh-problem' : 'text-mh-muted'}`}>
                      {k === 'wrong' ? `Enter a number above 0 and up to ${K_MAX}.` : defaultK === null ? '' : `${round(defaultK)} is the value for ${part.material && knowsMaterial(part.material) ? part.material : 'steel'}.`}
                    </span>
                  </div>
                </div>
              ) : <p className="m-0 text-sm text-mh-muted">This part has no bends.</p>}
              <div className="flex flex-wrap gap-2">
                {fitToCut && (
                  <Button type="button" disabled={!upToDate} onClick={() => saveDxf(shown!.drawing.dxf!, `${stem}${solids!.length > 1 ? `_body${body + 1}` : ''}_flat.dxf`)}>
                    <Download aria-hidden="true" /> Download DXF
                  </Button>
                )}
                <Button type="button" variant="outline" disabled={!upToDate || making} onClick={savePdf}>
                  {making ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileText aria-hidden="true" />}
                  {making ? 'Making the PDF' : fitToCut ? 'Download PDF' : 'Download preview PDF'}
                </Button>
              </div>
            </div>
            {pdfFailed && <Notice tone="problem" title="The PDF could not be made."><p className="m-0">{pdfFailed}</p></Notice>}

            <figure className={`m-0 min-w-0 overflow-hidden rounded-lg border bg-white ${fitToCut ? 'border-mh-rule' : 'border-2 border-mh-problem'}`} aria-busy={!upToDate}>
              {!fitToCut && <figcaption className="bg-mh-problem px-3 py-1.5 text-center text-sm font-bold text-white">Preview only, not for production</figcaption>}
              <div
                className={`[&>svg]:mx-auto [&>svg]:block [&>svg]:h-auto [&>svg]:max-h-[56vh] [&>svg]:w-full ${upToDate ? '' : 'opacity-50'}`}
                // The engine writes this drawing and escapes the names in it (workers/shared/src/unfold/svg.ts).
                dangerouslySetInnerHTML={{ __html: shown!.drawing.svg ?? '' }}
              />
            </figure>
            <Facts pattern={pattern} />
            {pattern.bends.length > 0 && <BendTable bends={pattern.bends} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
