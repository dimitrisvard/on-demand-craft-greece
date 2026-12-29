// Quote step 1, parts (rebuild Phase 5, mockups Quote1 and MobileQuote): a large drop zone first, then one row per
// part. Each dropped file becomes a part with a preview, the detected size, quantity, process, material and grade
// filtered by process, finish, tolerance (ISO 2768-m by default) and notes. Files stay in the browser until the
// request is sent; they are then uploaded one by one with progress and retry (UploadProgressPanel).
// With quote.sketch_upload (roadmap WP 2.6) the form also takes WebP and HEIC, asks for sketches and photos, prepares each
// photo when it is added (src/lib/preparePicture.ts) and shows it as a picture. Off: the lists and texts are as before.
import React, { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import { getIn } from 'formik';
import { useTranslation } from 'react-i18next';
import { Upload as UploadIcon, Box as BoxIcon, FileText, Copy, X, Pencil, ChevronUp, Plus, Paperclip } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useTenant } from '@/contexts/TenantContext';
import type { StepComponentProps, PartDetails } from '../types';
import Embedded3DPreview from '../PartPreview';
import PhotoPreview from '../PhotoPreview';
import { isPicture, preparedForUpload, SKETCH_EXTENSIONS, uniqueNames } from '@/lib/pictures';
import { useSiteFlag } from '@/lib/siteFlags';
import { quotePageCopy, sketchCopy, withSketchFormats } from '../../../../middleware/labels/quoteLabels';
import { Field, FieldError, IconButton, controlClass, describedBy } from '../fields';
import {
  CAPABILITY_TO_PROCESS, PROCESS_VALUES, THICKNESS_PROCESSES, TOLERANCE_VALUES, ROUGHNESS_VALUES, DOCUMENTATION_VALUES,
  materialsForProcess, gradesFor, materialFits, finishesFor, processLabel, materialLabel, gradeLabel, finishLabel,
  toleranceLabel, roughnessLabel, documentationLabel, suggestProcess, emptyPart, formatBytes, fileKind, hasPreview,
  fieldId, renumberParts, METAL_3D_PRINTING, type Translate,
} from '../quoteOptions';

/** Formats the form accepts; the server allow-list (workers/site/src/auth/constraints.ts) accepts all of them. */
export const ACCEPTED_EXTENSIONS = ['stp', 'step', 'igs', 'iges', 'stl', 'obj', '3mf', 'x_t', 'x_b', 'sldprt', 'dxf', 'dwg', 'pdf', 'png', 'jpg', 'jpeg', 'tif', 'tiff', 'zip'];
const acceptAttr = (extensions: readonly string[]) => extensions.map((e) => `.${e}`).join(',');
const MAX_FILE_BYTES = 50 * 1024 * 1024;

let uidCounter = 0;
const newUid = () => `p${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

function extOf(name: string): string {
  return name.toLowerCase().split('.').pop() ?? '';
}

const StepPartDetails: React.FC<StepComponentProps & { underUpload?: React.ReactNode }> = ({ formikProps, underUpload }) => {
  const { values, errors, touched, setFieldValue, handleBlur } = formikProps;
  const { t } = useTranslation();
  const tr = t as unknown as Translate;
  const page = quotePageCopy(tr);
  const { toast } = useToast();
  const { tenant } = useTenant();
  const dropInput = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [rejected, setRejected] = useState<string[]>([]);
  const sketches = useSiteFlag('quote.sketch_upload').on;
  const extensions = useMemo<readonly string[]>(() => (sketches ? [...ACCEPTED_EXTENSIONS, ...SKETCH_EXTENSIONS] : ACCEPTED_EXTENSIONS), [sketches]);
  const sketchText = sketchCopy((k, d) => t(k, d));
  /** Photos that are being prepared; the form stays usable. */
  const [preparing, setPreparing] = useState(0);
  // The parts as they are when a photo is ready, not as they were when it was chosen. setParts writes here at once: two
  // photos can be ready before the next render, and the second must find the first.
  const latestParts = useRef(values.parts);
  const renderedParts = useRef(values.parts);
  if (renderedParts.current !== values.parts) renderedParts.current = latestParts.current = values.parts;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(values.parts.slice(-1).map((p) => p.uid ?? '')));

  const enabledProcesses = tenant?.capabilities
    ? tenant.capabilities.filter((c) => c.isEnabled).map((c) => CAPABILITY_TO_PROCESS[c.key]).filter(Boolean)
    : null;
  const processes = PROCESS_VALUES.filter((p) => p === 'not-sure' || !enabledProcesses || enabledProcesses.includes(p));

  const setParts = (parts: PartDetails[]) => {
    latestParts.current = renumberParts(tr, parts);
    return setFieldValue('parts', latestParts.current);
  };

  /** Splits a file selection into accepted files and visible rejections (type or size). */
  const screen = (list: File[]): File[] => {
    const ok: File[] = [];
    const bad: string[] = [];
    for (const f of list) {
      if (!extensions.includes(extOf(f.name))) bad.push(t('mh_q_file_type_rejected', '{{name}}: this file type is not accepted.', { name: f.name }));
      else if (f.size > MAX_FILE_BYTES) bad.push(t('mh_q_file_size_rejected', '{{name}}: larger than 50 MB. Send it as a ZIP or by e-mail.', { name: f.name }));
      else ok.push(f);
    }
    setRejected(bad);
    if (bad.length) {
      toast({ title: t('mh_q_files_rejected_title', 'Some files were not added'), description: bad.join(' '), variant: 'destructive' });
    }
    return ok;
  };

  /** Hands the accepted files on: at once, or after the photos among them are prepared. */
  const withPrepared = (list: File[], add: (files: File[]) => void) => {
    const files = screen(list);
    if (!files.length) return;
    if (!sketches || !files.some((f) => isPicture(f.name))) return add(files);
    setPreparing((n) => n + 1);
    void preparedForUpload(files)
      .then(({ files: ready, refused }) => {
        if (refused.length) setRejected((prev) => [...prev, ...refused.map((name) => t('mh_q_photo_refused', '{{name}}: we cannot read this file as a photo. Please send it as JPG or PNG.', { name }))]);
        if (ready.length) add(ready);
      })
      .finally(() => setPreparing((n) => n - 1));
  };

  /** Every accepted file becomes its own part. */
  const addFilesAsParts = (list: File[]) => withPrepared(list, (files) => {
    const added = files.map((f) => {
      const process = suggestProcess(f.name);
      return emptyPart('', { uid: newUid(), files: [f], process: processes.includes(process as typeof processes[number]) ? process : '' });
    });
    setParts([...latestParts.current, ...added]);
    setExpanded(new Set([added[added.length - 1].uid as string]));
  });

  const addFilesToPart = (uid: string | undefined, position: number, list: File[]) => withPrepared(list, (chosen) => {
    const parts = latestParts.current;
    const index = uid ? parts.findIndex((p) => p.uid === uid) : position;
    const part = parts[index];
    if (!part) return;
    // Two files of one name in a part would count as one stored file (workers/shared/src/business/request-facts.ts).
    const files = uniqueNames(chosen, part.files.map((f) => f.name));
    const names = files.map((f) => f.name);
    const next = { ...part, files: [...part.files, ...files], draftFileNames: (part.draftFileNames ?? []).filter((n) => !names.includes(n)) };
    if (!part.process && part.files.length === 0) next.process = suggestProcess(files[0].name);
    setParts(parts.map((p, i) => (i === index ? next : p)));
  });

  const removeFile = (index: number, fileIndex: number) => {
    const part = latestParts.current[index];
    setParts(latestParts.current.map((p, i) => (i === index ? { ...part, files: part.files.filter((_, j) => j !== fileIndex) } : p)));
  };

  const removePart = (index: number) => {
    setParts(latestParts.current.filter((_, i) => i !== index));
    // Focus moves to the drop zone button so keyboard users do not lose their place.
    setTimeout(() => document.getElementById('q-browse')?.focus(), 0);
  };

  const duplicatePart = (index: number) => {
    const copy = { ...latestParts.current[index], uid: newUid(), userModifiedName: false };
    const parts = [...latestParts.current];
    parts.splice(index + 1, 0, copy);
    setParts(parts);
    setExpanded(new Set([copy.uid as string]));
  };

  const addEmptyPart = () => {
    const part = emptyPart('', { uid: newUid() });
    setParts([...latestParts.current, part]);
    setExpanded(new Set([part.uid as string]));
  };

  const toggle = (uid: string) => setExpanded((prev) => {
    const next = new Set(prev);
    if (next.has(uid)) next.delete(uid); else next.add(uid);
    return next;
  });

  const listError = typeof errors.parts === 'string' ? errors.parts : undefined;
  /** A part with a shown error stays open, so the error and its field are visible and focusable. */
  const partHasVisibleErrors = (index: number) => {
    const e = getIn(errors, `parts[${index}]`);
    const tc = getIn(touched, `parts[${index}]`);
    return !!e && typeof e === 'object' && !!tc && Object.keys(e).some((f) => tc[f]);
  };
  // ...and stays open once its errors are fixed, so it does not fold away while the visitor is still in it.
  const errorUids = values.parts.filter((_, i) => partHasVisibleErrors(i)).map((p) => p.uid ?? '').join(',');
  useEffect(() => {
    if (!errorUids) return;
    setExpanded((prev) => {
      const ids = errorUids.split(',');
      if (ids.every((id) => prev.has(id))) return prev;
      return new Set([...prev, ...ids]);
    });
  }, [errorUids]);

  return (
    <section aria-labelledby="q-step-title" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <h2 id="q-step-title" tabIndex={-1} className="mh-h2 !text-[28px] md:!text-[34px] outline-none">
          {page.stepPartsTitle}
        </h2>
        <p className="m-0 max-w-[68ch] text-[16px] leading-[1.55] text-mh-slate">
          {page.stepPartsIntro}
        </p>
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); addFilesAsParts(Array.from(e.dataTransfer.files)); }}
        className={`flex flex-wrap items-center gap-4 rounded-[10px] border-[1.5px] border-dashed px-5 transition-colors duration-200 ${
          values.parts.length ? 'py-[18px]' : 'py-10 md:py-14'
        } ${dragging ? 'border-mh-teal bg-mh-tint' : listError ? 'border-mh-problem bg-white' : 'border-[#7DB9DE] bg-[#F5FAFE] hover:border-mh-teal'}`}
      >
        <span aria-hidden="true" className="inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal">
          <UploadIcon className="h-[22px] w-[22px]" />
        </span>
        <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-0.5">
          <span className="text-[16px] font-bold text-mh-graphite">
            {values.parts.length
              ? t('mh_q_drop_more', 'Drop more files here')
              : sketches ? sketchText.drop : t('mh_q_drop_first', 'Drop your 3D models or drawings here')}
          </span>
          <span id="q-drop-hint" className="text-[13px] leading-[1.6] text-mh-muted">
            {(sketches ? withSketchFormats : String)(t('mh_q_drop_hint', 'STEP, IGES, STL, OBJ, 3MF, Parasolid, SolidWorks, DXF, DWG, PDF, PNG, JPG, TIFF or ZIP. Up to 50 MB per file. Each file becomes one part.'))}
          </span>
          {sketches && (
            <span id="q-sketch-hint" className="mt-2 text-[14px] leading-[1.5] text-mh-slate">
              <strong className="block text-mh-graphite">{sketchText.title}</strong>
              {sketchText.text}
            </span>
          )}
        </div>
        <button
          id="q-browse"
          type="button"
          onClick={() => dropInput.current?.click()}
          aria-describedby={`q-drop-hint${sketches ? ' q-sketch-hint' : ''}${listError ? ' q-parts-error' : ''}`}
          className={`mh-btn ${values.parts.length ? 'mh-btn-outline' : 'mh-btn-action'}`}
        >
          {t('mh_q_browse', 'Browse files')}
        </button>
        <input
          ref={dropInput}
          type="file"
          multiple
          accept={acceptAttr(extensions)}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(e) => { addFilesAsParts(Array.from(e.target.files ?? [])); e.target.value = ''; }}
        />
      </div>
      <FieldError id="q-parts" error={listError} />
      {sketches && <p role="status" className={preparing > 0 ? 'm-0 text-[14px] text-mh-slate' : 'sr-only'}>{preparing > 0 ? t('mh_q_photo_busy', 'Preparing your photo') : ''}</p>}
      {rejected.length > 0 && (
        <ul className="m-0 list-none p-0 text-[14px] text-mh-problem" aria-live="polite">
          {rejected.map((r) => <li key={r}>{r}</li>)}
        </ul>
      )}
      {underUpload}

      {values.parts.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-4 p-0" aria-label={t('mh_q_parts_list', 'Your parts')}>
          {values.parts.map((part, index) => (
            <PartRow
              key={part.uid ?? index}
              part={part}
              index={index}
              open={expanded.has(part.uid ?? '') || values.parts.length === 1 || partHasVisibleErrors(index)}
              canCollapse={values.parts.length > 1}
              processes={processes as unknown as string[]}
              t={tr}
              errors={getIn(errors, `parts[${index}]`)}
              touched={getIn(touched, `parts[${index}]`)}
              setFieldValue={setFieldValue}
              onBlur={handleBlur}
              onToggle={() => toggle(part.uid ?? '')}
              onRemove={() => removePart(index)}
              onDuplicate={() => duplicatePart(index)}
              onAddFiles={(files) => addFilesToPart(part.uid, index, files)}
              accept={acceptAttr(extensions)}
              sketches={sketches}
              onRemoveFile={(fi) => removeFile(index, fi)}
            />
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-3">
        {values.parts.length > 0 && (
          <button
            type="button"
            onClick={() => dropInput.current?.click()}
            className="flex min-h-[56px] flex-[1_1_220px] cursor-pointer items-center justify-center gap-2 rounded-[10px] border-[1.5px] border-dashed border-mh-rule-strong bg-mh-paper px-4 text-[15px] font-bold text-mh-teal transition-colors duration-200 hover:border-mh-teal hover:bg-mh-tint"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            {t('mh_q_add_part', 'Add another part')}
          </button>
        )}
        <button type="button" onClick={addEmptyPart} className="mh-link min-h-[44px] self-center bg-transparent text-[15px]">
          {t('mh_q_add_part_no_file', 'Add a part without a file')}
        </button>
      </div>
    </section>
  );
};

interface PartRowProps {
  part: PartDetails;
  index: number;
  open: boolean;
  canCollapse: boolean;
  processes: string[];
  t: Translate;
  errors: Record<string, string> | undefined;
  touched: Record<string, boolean> | undefined;
  setFieldValue: (field: string, value: unknown, shouldValidate?: boolean) => unknown;
  onBlur: (e: React.FocusEvent) => void;
  onToggle: () => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onAddFiles: (files: File[]) => void;
  onRemoveFile: (fileIndex: number) => void;
  accept: string;
  /** quote.sketch_upload is on. */
  sketches: boolean;
}

function PartRow({ part, index, open, canCollapse, processes, t, errors, touched, setFieldValue, onBlur, onToggle, onRemove, onDuplicate, onAddFiles, onRemoveFile, accept, sketches }: PartRowProps) {
  const photos = sketches && !part.files.some((f) => hasPreview(f.name)) ? part.files.filter((f) => isPicture(f.name)) : [];
  const drawingInput = useRef<HTMLInputElement>(null);
  const base = `parts[${index}]`;
  const id = (f: string) => fieldId(`${base}.${f}`);
  const err = (f: string) => (touched?.[f] ? (errors?.[f] as string | undefined) : undefined);
  const set = (f: string, v: unknown) => setFieldValue(`${base}.${f}`, v);
  const mainFile = part.files[0];
  const title = mainFile?.name ?? part.draftFileNames?.[0] ?? part.name;
  const bodyId = `q-part-body-${part.uid ?? index}`;
  const headingId = `q-part-title-${part.uid ?? index}`;
  const sheet = THICKNESS_PROCESSES.includes(part.process);
  const materials = materialsForProcess(part.process);
  const grades = part.material ? gradesFor(part.material, part.process) : [];
  const finishes = finishesFor(part.material);
  const hasErrors = !!errors && typeof errors === 'object' && Object.keys(errors).some((f) => touched?.[f]);
  const processHint = mainFile && part.process && part.process === suggestProcess(mainFile.name)
    ? t('mh_q_process_suggested', 'Suggested from the file type. Change it if needed.') : undefined;
  const materialHint = part.process === '3d-printing' && !METAL_3D_PRINTING
    ? t('mh_q_3dp_plastics_only', 'Plastics only here. For a metal part choose CNC machining, or "Not sure" and describe it in the notes.') : undefined;
  const missingDraftFiles = (part.draftFileNames ?? []).filter((n) => !part.files.some((f) => f.name === n));

  const onDims = useCallback((d: { x: number; y: number; z: number }) => {
    const cur = part._dimensions;
    if (!cur || cur.x !== d.x || cur.y !== d.y || cur.z !== d.z) setFieldValue(`${base}._dimensions`, d);
  }, [part._dimensions, setFieldValue, base]);

  const changeProcess = (process: string) => {
    set('process', process);
    if (!materialFits(process, part.material, part.materialSubtype)) {
      set('material', '');
      set('materialSubtype', '');
    }
    if (!THICKNESS_PROCESSES.includes(process)) set('thickness', '');
    // "Sheet metal (cut and bent)" is bent unless the visitor says otherwise; the box stays free to clear.
    if (process !== part.process) set('needsBending', process === 'sheet-metal');
  };

  const changeMaterial = (material: string) => {
    set('material', material);
    const options = material ? gradesFor(material, part.process) : [];
    set('materialSubtype', options.length === 1 ? options[0] : material === 'not-sure' ? 'not-sure' : '');
    if (part.surfaceTreatment && !finishesFor(material).includes(part.surfaceTreatment)) set('surfaceTreatment', 'none');
  };

  const summary = [
    part.process ? processLabel(t, part.process) : '',
    part.material ? [materialLabel(t, part.material), part.materialSubtype && part.materialSubtype !== 'not-sure' && part.material !== 'not-sure' ? gradeLabel(t, part.material, part.materialSubtype) : ''].filter(Boolean).join(' ') : '',
    t('mh_q_pcs', '{{qty}} pcs', { qty: part.quantity || 0 }),
  ].filter(Boolean).join(', ');

  return (
    <li>
      <article aria-labelledby={headingId} className={`overflow-hidden rounded-[10px] bg-white border ${hasErrors ? 'border-mh-problem' : 'border-mh-rule'}`}>
        <div className={`flex flex-wrap items-center gap-3 bg-mh-paper px-4 py-3 md:px-5 ${open ? 'border-b border-mh-rule' : ''}`}>
          <span aria-hidden="true" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal">
            {mainFile && hasPreview(mainFile.name) ? <BoxIcon className="h-[22px] w-[22px]" /> : <FileText className="h-[22px] w-[22px]" />}
          </span>
          <div className="flex min-w-0 flex-[1_1_200px] flex-col">
            <h3 id={headingId} className={`m-0 truncate text-[15px] leading-[1.35] text-mh-graphite ${mainFile || part.draftFileNames?.[0] ? 'font-mono font-semibold' : 'font-bold'}`}>
              <span className="sr-only">{part.name}: </span>{title}
            </h3>
            {open ? (
              <span className="font-mono text-[13px] text-mh-muted">
                {mainFile
                  ? [formatBytes(mainFile.size), fileKind(mainFile.name)].join(', ')
                  : t('mh_q_no_file', 'No file attached')}
              </span>
            ) : (
              <span className="text-[14px] text-mh-graphite">{summary}</span>
            )}
          </div>
          {part.files.length > 0 && (
            <span className="mh-status rounded-full bg-mh-tint px-2.5 py-1 text-[12.5px] font-bold text-mh-teal" style={{ ['--mh-status' as string]: '#0369A1' }}>
              {t('mh_q_file_ready', 'Uploads when you send')}
            </span>
          )}
          {hasErrors && !open && (
            <span className="mh-status rounded-full bg-[#FEF2F2] px-2.5 py-1 text-[12.5px] font-bold text-mh-problem" style={{ ['--mh-status' as string]: '#B91C1C' }}>
              {t('mh_q_part_needs_input', 'Needs your input')}
            </span>
          )}
          <div className="flex gap-1.5">
            {canCollapse && (
              open ? (
                <IconButton label={t('mh_q_collapse_part', 'Close {{name}}', { name: title })} onClick={onToggle} expanded controls={bodyId}>
                  <ChevronUp className="h-[18px] w-[18px]" aria-hidden="true" />
                </IconButton>
              ) : (
                <button type="button" onClick={onToggle} aria-expanded={false} aria-controls={bodyId} className="mh-btn mh-btn-outline mh-btn-sm min-h-[44px]">
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                  {t('mh_q_edit', 'Edit')}
                  <span className="sr-only"> {title}</span>
                </button>
              )
            )}
            <IconButton label={t('mh_q_duplicate_part', 'Duplicate {{name}}', { name: title })} onClick={onDuplicate}>
              <Copy className="h-[18px] w-[18px]" aria-hidden="true" />
            </IconButton>
            <IconButton label={t('mh_q_remove_part', 'Remove {{name}}', { name: title })} onClick={onRemove}>
              <X className="h-[18px] w-[18px]" aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        <div id={bodyId} hidden={!open} className="flex flex-wrap">
          {open && (
            <>
              <div className="flex min-w-0 flex-[1_1_300px] flex-col bg-mh-desk">
                {photos.length > 0 ? <PhotoPreview files={photos} /> : <Embedded3DPreview files={part.files} onDimensionsChange={onDims} />}
              </div>
              <div className="grid min-w-0 flex-[2_1_400px] content-start gap-4 p-4 md:p-6 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
                {missingDraftFiles.length > 0 && (
                  <p className="col-span-full m-0 flex items-start gap-2 rounded-[8px] border border-[#FDE68A] bg-[#FFFBEB] p-3 text-[14px] text-mh-slate">
                    <span aria-hidden="true" className="mt-[7px] inline-block h-2 w-2 shrink-0 rounded-full bg-mh-warn" />
                    <span>{t('mh_q_draft_file_missing', 'Add the file again: {{names}}. Files are not kept in a saved draft.', { names: missingDraftFiles.join(', ') })}</span>
                  </p>
                )}
                <Field id={id('process')} label={t('mh_q_process', 'Process')} required error={err('process')} hint={processHint}>
                  <select id={id('process')} name={`${base}.process`} value={part.process} onBlur={onBlur}
                    onChange={(e) => changeProcess(e.target.value)} className={controlClass(!!err('process'))}
                    aria-invalid={!!err('process')} aria-describedby={describedBy(id('process'), processHint, err('process'))}>
                    <option value="">{t('mh_q_choose', 'Choose')}</option>
                    {processes.map((p) => <option key={p} value={p}>{processLabel(t, p)}</option>)}
                  </select>
                </Field>

                <Field id={id('material')} label={t('mh_q_material', 'Material')} required error={err('material')} hint={materialHint}>
                  <select id={id('material')} name={`${base}.material`} value={part.material} onBlur={onBlur}
                    onChange={(e) => changeMaterial(e.target.value)} className={controlClass(!!err('material'))}
                    aria-invalid={!!err('material')} aria-describedby={describedBy(id('material'), materialHint, err('material'))}>
                    <option value="">{t('mh_q_choose', 'Choose')}</option>
                    {materials.map((m) => <option key={m} value={m}>{materialLabel(t, m)}</option>)}
                  </select>
                </Field>

                {part.material && part.material !== 'not-sure' && (
                  <Field id={id('materialSubtype')} label={t('mh_q_grade', 'Grade')} required error={err('materialSubtype')}>
                    <select id={id('materialSubtype')} name={`${base}.materialSubtype`} value={part.materialSubtype} onBlur={onBlur}
                      onChange={(e) => set('materialSubtype', e.target.value)} className={controlClass(!!err('materialSubtype'))}
                      aria-invalid={!!err('materialSubtype')} aria-describedby={describedBy(id('materialSubtype'), undefined, err('materialSubtype'))}>
                      <option value="">{t('mh_q_choose', 'Choose')}</option>
                      {grades.map((g) => <option key={g} value={g}>{gradeLabel(t, part.material, g)}</option>)}
                    </select>
                  </Field>
                )}

                {sheet && (
                  <Field id={id('thickness')} label={t('mh_q_thickness', 'Sheet thickness (mm)')} required error={err('thickness')}>
                    <input id={id('thickness')} name={`${base}.thickness`} type="number" inputMode="decimal" step="0.1" min="0.1"
                      value={part.thickness} onBlur={onBlur} onChange={(e) => set('thickness', e.target.value)}
                      className={controlClass(!!err('thickness'))} aria-invalid={!!err('thickness')}
                      aria-describedby={describedBy(id('thickness'), undefined, err('thickness'))} />
                  </Field>
                )}

                <Field id={id('surfaceTreatment')} label={t('mh_q_finish', 'Finish')}>
                  <select id={id('surfaceTreatment')} name={`${base}.surfaceTreatment`} value={part.surfaceTreatment || 'none'}
                    onChange={(e) => set('surfaceTreatment', e.target.value)} className={controlClass(false)}>
                    {finishes.map((f) => <option key={f} value={f}>{finishLabel(t, f)}</option>)}
                  </select>
                </Field>

                <Field id={id('quantity')} label={t('mh_q_quantity', 'Quantity')} required error={err('quantity')}>
                  <input id={id('quantity')} name={`${base}.quantity`} type="number" inputMode="numeric" min="1" step="1"
                    value={Number.isFinite(part.quantity) ? part.quantity : ''} onBlur={onBlur}
                    onChange={(e) => set('quantity', e.target.value === '' ? '' : Number(e.target.value))}
                    className={controlClass(!!err('quantity'))} aria-invalid={!!err('quantity')}
                    aria-describedby={describedBy(id('quantity'), undefined, err('quantity'))} />
                </Field>

                {part.surfaceTreatment === 'other' && (
                  <Field id={id('surfaceTreatmentOther')} label={t('mh_q_finish_other', 'Describe the finish')} required error={err('surfaceTreatmentOther')} className="col-span-full">
                    <input id={id('surfaceTreatmentOther')} name={`${base}.surfaceTreatmentOther`} value={part.surfaceTreatmentOther}
                      onBlur={onBlur} onChange={(e) => set('surfaceTreatmentOther', e.target.value)}
                      className={controlClass(!!err('surfaceTreatmentOther'))} aria-invalid={!!err('surfaceTreatmentOther')}
                      aria-describedby={describedBy(id('surfaceTreatmentOther'), undefined, err('surfaceTreatmentOther'))} />
                  </Field>
                )}

                <Field id={id('tolerance')} label={t('mh_q_tolerance', 'Tolerance')} className="col-span-full"
                  hint={t('mh_q_tolerance_hint', 'General tolerances apply where the drawing gives none. Mark tighter features on a drawing.')}>
                  <select id={id('tolerance')} name={`${base}.tolerance`} value={part.tolerance}
                    onChange={(e) => set('tolerance', e.target.value)} className={controlClass(false)}
                    aria-describedby={`${id('tolerance')}-hint`}>
                    {TOLERANCE_VALUES.map((v) => <option key={v} value={v}>{toleranceLabel(t, v)}</option>)}
                  </select>
                </Field>

                {part.process === 'sheet-metal' && (
                  <label className="col-span-full flex min-h-[44px] items-center gap-3 text-[15px]">
                    <input type="checkbox" checked={part.needsBending} onChange={(e) => set('needsBending', e.target.checked)}
                      className="h-5 w-5 accent-[#0369A1]" />
                    {t('mh_q_bending', 'The part is bent (not only cut)')}
                  </label>
                )}

                <Field id={id('comments')} label={t('mh_q_notes', 'Notes for the engineer')} optional className="col-span-full">
                  <textarea id={id('comments')} name={`${base}.comments`} rows={2} value={part.comments}
                    onChange={(e) => set('comments', e.target.value)}
                    placeholder={t('mh_q_notes_placeholder', 'Anything we should know: threads, critical surfaces, deadline')}
                    className={`${controlClass(false)} resize-y`} />
                </Field>

                <details className="col-span-full border-t border-mh-rule pt-3">
                  <summary className="min-h-[44px] cursor-pointer py-2 text-[15px] font-bold text-mh-teal hover:text-mh-teal-hover">{t('mh_q_more_options', 'More options: surface roughness and documentation')}</summary>
                  <div className="grid gap-4 pt-2 [grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr))]">
                    <Field id={id('surfaceRoughness')} label={t('mh_q_roughness', 'Surface roughness')}>
                      <select id={id('surfaceRoughness')} value={part.surfaceRoughness} onChange={(e) => set('surfaceRoughness', e.target.value)} className={controlClass(false)}>
                        {ROUGHNESS_VALUES.map((v) => <option key={v} value={v}>{roughnessLabel(t, v)}</option>)}
                      </select>
                    </Field>
                    <Field id={id('documentation')} label={t('mh_q_documentation', 'Documentation with the parts')}>
                      <select id={id('documentation')} value={part.documentation || 'none'} onChange={(e) => set('documentation', e.target.value)} className={controlClass(false)}>
                        {DOCUMENTATION_VALUES.map((v) => <option key={v} value={v}>{documentationLabel(t, v)}</option>)}
                      </select>
                    </Field>
                  </div>
                </details>

                <div className="col-span-full flex flex-col gap-2">
                  {part.files.length > 0 && (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label={t('mh_q_files_of_part', 'Files of this part')}>
                      {part.files.map((f, fi) => (
                        <li key={`${f.name}-${fi}`} className="flex items-center justify-between gap-3 rounded-[8px] border border-mh-rule bg-mh-paper py-1 pl-3 pr-1 text-[13px]">
                          <span className="min-w-0 truncate font-mono"><span className="font-semibold text-mh-graphite">{f.name}</span> <span className="text-mh-muted">{formatBytes(f.size)}</span></span>
                          <IconButton label={t('mh_q_remove_file', 'Remove file {{name}}', { name: f.name })} onClick={() => onRemoveFile(fi)}>
                            <X className="h-4 w-4" aria-hidden="true" />
                          </IconButton>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-center gap-3">
                    <button type="button" onClick={() => drawingInput.current?.click()} className="mh-btn mh-btn-outline mh-btn-sm min-h-[44px]">
                      <Paperclip className="h-4 w-4" aria-hidden="true" />
                      {part.files.length ? t('mh_q_attach_drawing', 'Attach a drawing (PDF)') : t('mh_q_attach_file', 'Attach a file')}
                    </button>
                    <span className="text-[14px] text-mh-muted">{t('mh_q_drawing_hint', 'A drawing is needed for threads and tight tolerances.')}</span>
                    <input ref={drawingInput} type="file" multiple accept={accept} className="sr-only" tabIndex={-1} aria-hidden="true"
                      onChange={(e) => { onAddFiles(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </article>
    </li>
  );
}

export default StepPartDetails;
