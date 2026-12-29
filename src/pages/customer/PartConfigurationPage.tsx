import { useState, useEffect, lazy, Suspense } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { ArrowLeft, Plus, Minus, Upload, Rocket, Box, Save, Loader2, FileText, Download, Trash2 } from 'lucide-react';
import PictureThumb, { firstPicture } from '@/components/rfq/PictureThumb';
import { preparedForUpload, SKETCH_EXTENSIONS, uniqueNames } from '@/lib/pictures';
import { useSiteFlag } from '@/lib/siteFlags';
import { uploadRfqFile, deleteRfqFile, downloadAndSaveRfqFile } from '@/utils/rfqFileStorage';
import { drawingOf, isModelFile, modelOf, thumbOf } from '@/components/shared/partFiles';
import {
  materialOptions,
  surfaceRoughnessOptions,
  toleranceOptions,
  surfaceTreatmentOptions,
} from '@/components/quote-form/constants/materialOptions';
import type { RFQ, RfqItem } from '@/types/customer';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import { CONTACT } from '@/design/facts';
import { materialText } from '../../../workers/shared/src/business/part-text';
import { keepSource } from '../../../workers/shared/src/business/replacement-part';
import { canEditParts, customerFiles, keptValues, partsWithoutPrices, portalErrorText, requestName, type PortalRfq } from '@/components/customer-portal/portalQuote';
import {
  finishLabel, gradeLabel, materialLabel, processLabel, speedHint, speedLabel, toleranceLabel, type Translate,
} from '@/components/quote-form/quoteOptions';

const PartThumbnail3D = lazy(() => import('@/components/shared/PartThumbnail3D'));
const ThreeDViewerModal = lazy(() => import('@/components/ThreeDViewerModal'));

interface RfqFile {
  id: string;
  rfq_id: string;
  part_id?: string | null;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  created_at: string;
}

const thicknessOptions = [
  { value: '0.5', label: '0.5 mm' },
  { value: '0.8', label: '0.8 mm' },
  { value: '1', label: '1.0 mm' },
  { value: '1.5', label: '1.5 mm' },
  { value: '2', label: '2.0 mm' },
  { value: '2.5', label: '2.5 mm' },
  { value: '3', label: '3.0 mm' },
  { value: '4', label: '4.0 mm' },
  { value: '5', label: '5.0 mm' },
  { value: '6', label: '6.0 mm' },
  { value: '8', label: '8.0 mm' },
  { value: '10', label: '10.0 mm' },
  { value: '12', label: '12.0 mm' },
  { value: '15', label: '15.0 mm' },
  { value: '20', label: '20.0 mm' },
  { value: '25', label: '25.0 mm' },
];

// The labels below are the English values stored with the request for staff (description, original_values);
// what the customer sees comes from quoteOptions (processLabel, materialLabel ...) and t().
/* i18n-ignore-start */
const manufacturingProcessOptions = [
  { value: 'cnc-milling', label: 'CNC Milling' },
  { value: 'turning', label: 'Turning' },
  { value: 'laser-cutting', label: 'Laser Cutting' },
  { value: 'sheet-metal', label: 'Sheet Metal' },
  { value: '3d-printing', label: '3D Printing' },
  { value: 'injection-molding', label: 'Injection Molding' },
];
/* i18n-ignore-end */

const partMarkingOptions = [
  { id: 'bag-and-tag', key: 'mh_pc_mark_bag', label: 'Bag and tag' },
  { id: 'engraving', key: 'mh_pc_mark_engraving', label: 'Engraving' },
  { id: 'laser-mark', key: 'mh_pc_mark_laser', label: 'Laser marking' },
];

export default function PartConfigurationPage() {
  const { quoteId, partIndex } = useParams<{ quoteId: string; partIndex: string }>();
  const { toast } = useToast();
  const { t } = useTranslation();
  const tr = t as unknown as Translate;
  /** A translated label, or the stored English one when the value is not in the quote form's lists. */
  const shown = (label: string, value: string, fallback: string) => (label === value ? fallback : label);
  const [rfq, setRfq] = useState<RFQ | null>(null);
  const [loading, setLoading] = useState(true);

  // Files state
  const [partFiles, setPartFiles] = useState<RfqFile[]>([]);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const [viewerOpen, setViewerOpen] = useState(false);

  // Form state
  const [quantity, setQuantity] = useState(1);
  const [process, setProcess] = useState('');
  const [materialCategory, setMaterialCategory] = useState('');
  const [materialSubtype, setMaterialSubtype] = useState('');
  const [surfaceTreatment, setSurfaceTreatment] = useState('none');
  const [tolerance, setTolerance] = useState('');
  const [surfaceRoughness, setSurfaceRoughness] = useState('');
  const [thickness, setThickness] = useState('');
  const [needsBending, setNeedsBending] = useState(false);
  const [partMarking, setPartMarking] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [deliverySpeed, setDeliverySpeed] = useState('standard');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);

  const idx = parseInt(partIndex || '0', 10);

  useEffect(() => {
    if (quoteId) {
      fetchRfq();
    }
  }, [quoteId]);

  const fetchRfq = async () => {
    try {
      setLoading(true);
      const [rfqRes, filesRes] = await Promise.all([
        supabase.from('rfqs').select('*').eq('id', quoteId!).single(),
        supabase.from('rfq_files').select('*').eq('rfq_id', quoteId!),
      ]);

      if (rfqRes.error) throw rfqRes.error;

      const rfqData = rfqRes.data as unknown as RFQ;
      setRfq(rfqData);

      // Pre-fill form from existing part data
      const parts = rfqData.parts_details || [];
      const part = parts[idx];
      if (part) {
        setQuantity(part.quantity || 1);

        // Pre-fill from original_values if available
        const ov = part.original_values as Record<string, any> | undefined;
        if (ov) {
          if (ov.process) setProcess(ov.process);
          if (ov.material) setMaterialCategory(ov.material);
          if (ov.materialSubtype) setMaterialSubtype(ov.materialSubtype);
          if (ov.surfaceTreatment) setSurfaceTreatment(ov.surfaceTreatment);
          if (ov.tolerance) setTolerance(ov.tolerance);
          if (ov.surfaceRoughness) setSurfaceRoughness(ov.surfaceRoughness);
          if (ov.thickness) setThickness(ov.thickness);
          if (ov.needsBending !== undefined) setNeedsBending(!!ov.needsBending);
          if (ov.partMarking) setPartMarking(ov.partMarking.split(', ').filter(Boolean));
          if (ov.notes) setNotes(ov.notes);
          if (ov.deliverySpeed) setDeliverySpeed(ov.deliverySpeed);
        }
      }

      // The files of this part, and those that belong to no part: this page stored its uploads without one until 29 Dec 2026
      const allFiles = customerFiles((filesRes.data as unknown as RfqFile[]) || [], parts);
      const filesForPart = part?.id ? allFiles.filter((f) => !f.part_id || f.part_id === part.id) : allFiles;
      setPartFiles(filesForPart);

      // Generate signed URLs for 3D files
      const urlMap: Record<string, string> = {};
      const threeDFiles = filesForPart.filter((f) => isModelFile(f.file_name));
      await Promise.all(
        threeDFiles.map(async (f) => {
          const url = await getSignedUrl(f.file_path);
          if (url) urlMap[f.id] = url;
        })
      );
      setSignedUrls(urlMap);
    } catch (err: any) {
      toast({ title: t('mh_pc_load_error', 'The request could not be loaded'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  };

  const part: RfqItem | undefined = rfq?.parts_details?.[idx];

  const selectedMaterial = materialOptions.find((m) => m.value === materialCategory);

  // Find the primary 3D file for this part
  const threeDFile = modelOf(partFiles);
  const drawing = drawingOf(partFiles);
  const thumb = thumbOf(partFiles, signedUrls);
  // Sketches and photos (roadmap WP 2.6).
  const sketches = useSiteFlag('quote.sketch_upload').on;
  const photo = thumb || threeDFile ? undefined : firstPicture(partFiles);
  const threeDFileUrl = threeDFile ? signedUrls[threeDFile.id] : null;

  const downloadDrawing = (f: RfqFile) => downloadAndSaveRfqFile(f.file_path, f.file_name).catch(() =>
    toast({ title: t('mh_area_file_failed', 'This file could not be opened. It may no longer be stored.'), variant: 'destructive' }));

  // File upload handlers
  const handleFileDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const handleFileDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) await uploadFiles(files);
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length > 0) await uploadFiles(files);
    e.target.value = '';
  };

  const uploadFiles = async (chosen: File[]) => {
    if (!quoteId) return;
    setUploading(true);
    let files = chosen;
    if (sketches) {
      const prepared = await preparedForUpload(chosen);
      files = uniqueNames(prepared.files, partFiles.map((f) => f.file_name));
      for (const name of prepared.refused) {
        toast({ title: t('mh_pc_upload_failed', 'The upload failed'), description: t('mh_q_photo_refused', '{{name}}: we cannot read this file as a photo. Please send it as JPG or PNG.', { name }), variant: 'destructive' });
      }
      if (!files.length) {
        setUploading(false);
        return;
      }
    }
    const partId = part?.id || undefined;
    let successCount = 0;
    for (const file of files) {
      const result = await uploadRfqFile(file, quoteId, partId);
      if (result.success) successCount++;
    }
    if (successCount > 0) {
      toast({ title: t('mh_pc_files_uploaded', 'Files uploaded: {{count}}', { count: successCount }) });
      await fetchRfq();
    } else {
      toast({ title: t('mh_pc_upload_failed', 'The upload failed'), variant: 'destructive' });
    }
    setUploading(false);
  };

  const handleDeleteFile = async (file: RfqFile) => {
    if (!confirm(t('mh_pc_delete_confirm', 'Delete "{{name}}"?', { name: file.file_name }))) return;
    setDeletingFileId(file.id);
    const success = await deleteRfqFile(file.file_path, file.id);
    if (success) {
      toast({ title: t('mh_pc_file_deleted', 'File deleted') });
      setPartFiles((prev) => prev.filter((f) => f.id !== file.id));
    } else {
      toast({ title: t('mh_pc_delete_failed', 'The file could not be deleted'), variant: 'destructive' });
    }
    setDeletingFileId(null);
  };

  const handlePartMarkingToggle = (markingId: string) => {
    setPartMarking((prev) =>
      prev.includes(markingId) ? prev.filter((id) => id !== markingId) : [...prev, markingId]
    );
  };

  const handleSave = async () => {
    if (!rfq) return;
    try {
      setSaving(true);
      // Only an unpriced request reaches this point (canEditParts); prices are never sent from the browser.
      const labels = {
        processLabel: manufacturingProcessOptions.find(p => p.value === process)?.label || process,
        materialLabel: materialOptions.find(m => m.value === materialCategory)?.label || materialCategory,
        materialSubtypeLabel: selectedMaterial?.subtypes.find(s => s.value === materialSubtype)?.label || materialSubtype,
        surfaceTreatmentLabel: surfaceTreatmentOptions.find(o => o.value === surfaceTreatment)?.label || surfaceTreatment,
        toleranceLabel: toleranceOptions.find(o => o.value === tolerance)?.label || tolerance,
        surfaceRoughnessLabel: surfaceRoughnessOptions.find(o => o.value === surfaceRoughness)?.label || surfaceRoughness,
      };
      const updatedParts = partsWithoutPrices((rfq.parts_details || []) as never) as unknown as RfqItem[];
      updatedParts[idx] = {
        ...updatedParts[idx],
        quantity,
        // Staff read this summary in the dashboard, and the offer prints it: words, not codes, and in English like the
        // other stored labels.
        /* i18n-ignore-start */
        description: [
          process && `Manufacturing Process: ${labels.processLabel}`,
          materialCategory && `Material: ${materialText(labels.materialLabel, labels.materialSubtypeLabel, materialSubtype)}`,
          surfaceTreatment && surfaceTreatment !== 'none' && `Surface Treatment: ${labels.surfaceTreatmentLabel}`,
          tolerance && `Tolerance: ${labels.toleranceLabel}`,
          surfaceRoughness && `Surface Roughness: ${labels.surfaceRoughnessLabel}`,
          thickness && `Thickness: ${thickness} mm`,
          needsBending && `Requires Bending: Yes`,
          partMarking.length > 0 && `Part Marking: ${partMarking.join(', ')}`,
          notes && `Notes: ${notes}`,
        ].filter(Boolean).join('\n'),
        /* i18n-ignore-end */
        original_values: keepSource(updatedParts[idx], {
          // What this page does not ask for stays with the part.
          ...keptValues(updatedParts[idx]),
          process,
          material: materialCategory,
          materialSubtype,
          surfaceTreatment,
          tolerance,
          surfaceRoughness,
          ...labels,
          thickness,
          needsBending,
          partMarking: partMarking.join(', '),
          notes,
          deliverySpeed,
        }),
      };

      const { error } = await supabase
        .from('rfqs')
        .update({ parts_details: updatedParts as any })
        .eq('id', rfq.id);

      if (error) throw error;
      toast({ title: t('mh_pc_saved', 'Part saved'), description: t('mh_pc_saved_body', 'Your changes are saved.') });
    } catch (err: any) {
      toast({ title: t('mh_pc_save_failed', 'The changes could not be saved'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      </div>
    );
  }

  if (rfq && part && !canEditParts(rfq as unknown as PortalRfq)) {
    const name = requestName(rfq as unknown as PortalRfq);
    return (
      <div className="rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
        <h1 className="mh-h3">{t('mh_portal_locked_title', 'This part can no longer be changed here')}</h1>
        <p className="mt-2 mh-muted">{t('mh_portal_locked_body', 'The request is priced or closed. Tell us what to change and we update the quote.')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link to={`/customer/quotes/${rfq.id}`} className="mh-btn mh-btn-outline mh-btn-sm">{t('mh_portal_back_quote', 'Back to the quote')}</Link>
          <a href={`mailto:${CONTACT.email}?subject=${encodeURIComponent(t('mh_portal_change_subject', 'Change to {{name}}', { name }))}`} className="mh-btn mh-btn-outline mh-btn-sm">{t('mh_portal_request_change', 'Request a change')}</a>
        </div>
      </div>
    );
  }

  if (!rfq || !part) {
    return (
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Box className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-xl font-semibold mb-2">{t('mh_pc_not_found', 'Part not found')}</h3>
          <p className="text-muted-foreground mb-6">
            {t('mh_pc_not_found_body', 'This part does not exist or has been removed.')}
          </p>
          <Button asChild variant="outline">
            <Link to={quoteId ? `/customer/quotes/${quoteId}` : '/customer/projects'}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              {t('mh_portal_back_quote', 'Back to the quote')}
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl">
      {/* Header */}
      <div className="mb-6">
        <Link
          to={`/customer/quotes/${quoteId}`}
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground transition-colors mb-4"
        >
          <ArrowLeft className="mr-1 h-4 w-4" />
          {t('mh_portal_back_quote', 'Back to the quote')}
        </Link>
        <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">
          {part.product_name || t('mh_portal_part_n', 'Part {{n}}', { n: idx + 1 })}
        </h1>
      </div>

      {/* Two-column layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Configuration Form */}
        <div className="lg:col-span-2 space-y-6">
          {/* Quantity Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_quantity', 'Quantity')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9"
                  onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                  aria-label={t('mh_pc_qty_less', 'One piece fewer')}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <Input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-24 text-center"
                  aria-label={t('mh_q_quantity', 'Quantity')}
                />
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9"
                  onClick={() => setQuantity((q) => q + 1)}
                  aria-label={t('mh_pc_qty_more', 'One piece more')}
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Technology Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_pc_technology', 'Manufacturing process')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="process">{t('mh_q_process', 'Process')}</Label>
                <Select value={process} onValueChange={setProcess}>
                  <SelectTrigger id="process">
                    <SelectValue placeholder={t('mh_pc_select_process', 'Choose a process')} />
                  </SelectTrigger>
                  <SelectContent>
                    {manufacturingProcessOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {shown(processLabel(tr, opt.value), opt.value, opt.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Material Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_material', 'Material')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="material-category">{t('mh_pc_material_family', 'Material group')}</Label>
                <Select
                  value={materialCategory}
                  onValueChange={(val) => {
                    setMaterialCategory(val);
                    setMaterialSubtype('');
                  }}
                >
                  <SelectTrigger id="material-category">
                    <SelectValue placeholder={t('mh_pc_select_material', 'Choose a material group')} />
                  </SelectTrigger>
                  <SelectContent>
                    {materialOptions.map((mat) => (
                      <SelectItem key={mat.value} value={mat.value}>
                        {shown(materialLabel(tr, mat.value), mat.value, mat.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedMaterial && selectedMaterial.subtypes.length > 0 && (
                <div className="space-y-2">
                  <Label htmlFor="material-subtype">{t('mh_q_grade', 'Grade')}</Label>
                  <Select value={materialSubtype} onValueChange={setMaterialSubtype}>
                    <SelectTrigger id="material-subtype">
                      <SelectValue placeholder={t('mh_pc_select_grade', 'Choose a grade')} />
                    </SelectTrigger>
                    <SelectContent>
                      {selectedMaterial.subtypes.map((sub) => (
                        <SelectItem key={sub.value} value={sub.value}>
                          {shown(gradeLabel(tr, selectedMaterial.value, sub.value), sub.value, sub.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

            </CardContent>
          </Card>

          {/* Thickness & Bending Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_pc_thickness_bending', 'Thickness and bending')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="thickness">{t('mh_pc_thickness', 'Material thickness')}</Label>
                <Select value={thickness} onValueChange={setThickness}>
                  <SelectTrigger id="thickness">
                    <SelectValue placeholder={t('mh_pc_select_thickness', 'Choose a thickness')} />
                  </SelectTrigger>
                  <SelectContent>
                    {thicknessOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox
                  id="needsBending"
                  checked={needsBending}
                  onCheckedChange={(checked) => setNeedsBending(!!checked)}
                />
                <Label htmlFor="needsBending" className="text-sm font-normal cursor-pointer">
                  {t('mh_pc_needs_bending', 'This part is bent')}
                </Label>
              </div>
            </CardContent>
          </Card>

          {/* Finish Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_finish', 'Finish')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="surface-treatment">{t('mh_pc_surface_treatment', 'Surface treatment')}</Label>
                <Select value={surfaceTreatment} onValueChange={setSurfaceTreatment}>
                  <SelectTrigger id="surface-treatment">
                    <SelectValue placeholder={t('mh_pc_select_finish', 'Choose a surface treatment')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{finishLabel(tr, 'none')}</SelectItem>
                    {surfaceTreatmentOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {shown(finishLabel(tr, opt.value), opt.value, opt.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Tolerance Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_tolerance', 'Tolerance')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="tolerance">{t('mh_pc_tolerance_standard', 'Tolerance standard')}</Label>
                <Select value={tolerance} onValueChange={setTolerance}>
                  <SelectTrigger id="tolerance">
                    <SelectValue placeholder={t('mh_pc_select_tolerance', 'Choose a tolerance')} />
                  </SelectTrigger>
                  <SelectContent>
                    {toleranceOptions.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {shown(toleranceLabel(tr, opt.value), opt.value, opt.label)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Surface Roughness Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_roughness', 'Surface roughness')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="roughness">{t('mh_q_roughness', 'Surface roughness')}</Label>
                <Select value={surfaceRoughness} onValueChange={setSurfaceRoughness}>
                  <SelectTrigger id="roughness">
                    <SelectValue placeholder={t('mh_pc_select_roughness', 'Choose a surface roughness')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="standard">{t('mh_q_rough_standard', 'Standard, Ra 3.2 µm')}</SelectItem>
                    <SelectItem value="fine">{t('mh_pc_rough_fine', 'Fine, Ra 1.6 µm')}</SelectItem>
                    <SelectItem value="very-fine">{t('mh_pc_rough_very_fine', 'Very fine, Ra 0.8 µm')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>

          {/* Part Marking Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_pc_marking', 'Part marking')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {partMarkingOptions.map((opt) => (
                <div key={opt.id} className="flex items-center space-x-2">
                  <Checkbox
                    id={opt.id}
                    checked={partMarking.includes(opt.id)}
                    onCheckedChange={() => handlePartMarkingToggle(opt.id)}
                  />
                  <Label htmlFor={opt.id} className="text-sm font-normal cursor-pointer">
                    {t(opt.key, opt.label)}
                  </Label>
                </div>
              ))}
            </CardContent>
          </Card>


          {/* Additional Requirements Section */}
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardHeader className="pb-3">
              <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_pc_requirements', 'Other requirements')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <Label htmlFor="notes">{t('mh_pc_notes', 'Notes for production')}</Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('mh_pc_notes_placeholder', 'Anything else we should know to make this part')}
                  rows={4}
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right Column */}
        <div className="lg:col-span-1 space-y-6">
          {/* Pricing Panel */}
          <div className="sticky top-6 space-y-6">
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_q_speed', 'Speed')}</CardTitle>
              </CardHeader>
              <CardContent>
                <RadioGroup value={deliverySpeed} onValueChange={setDeliverySpeed} className="space-y-3">
                  <label
                    htmlFor="speed-standard"
                    className={`flex items-center justify-between p-3 rounded-[10px] border cursor-pointer transition-colors ${
                      deliverySpeed === 'standard'
                        ? 'border-mh-teal bg-[#F0F9FF]'
                        : 'border-mh-rule-strong hover:border-mh-teal'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="standard" id="speed-standard" />
                      <div>
                        <p className="text-sm font-medium">{speedLabel(tr, 'standard')}</p>
                        <p className="text-xs text-muted-foreground">{speedHint(tr, 'standard')}</p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-muted-foreground">---.-- &euro;</span>
                  </label>
                  <label
                    htmlFor="speed-express"
                    className={`flex items-center justify-between p-3 rounded-[10px] border cursor-pointer transition-colors ${
                      deliverySpeed === 'express'
                        ? 'border-mh-teal bg-[#F0F9FF]'
                        : 'border-mh-rule-strong hover:border-mh-teal'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="express" id="speed-express" />
                      <div className="flex items-center gap-1.5">
                        <div>
                          <p className="text-sm font-medium flex items-center gap-1">
                            {speedLabel(tr, 'express')}
                            <Rocket className="h-3.5 w-3.5 text-mh-teal" aria-hidden="true" />
                          </p>
                          <p className="text-xs text-muted-foreground">{speedHint(tr, 'express')}</p>
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-semibold text-muted-foreground">---.-- &euro;</span>
                  </label>
                </RadioGroup>
              </CardContent>
            </Card>

            {/* 3D Preview */}
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{(sketches && photo) || (drawing && !threeDFile) ? t('mh_pc_preview_photo', 'Preview') : t('mh_pc_preview', '3D preview')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {thumb ? (
                  <div className="flex justify-center">
                    <Suspense
                      fallback={
                        <div className="bg-muted rounded-lg flex items-center justify-center h-48 w-full">
                          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
                        </div>
                      }
                    >
                      <PartThumbnail3D
                        fileUrl={thumb.url}
                        fileName={thumb.name}
                      />
                    </Suspense>
                  </div>
                ) : (
                  <PictureThumb
                    file={photo}
                    className="max-h-64 w-full rounded-lg bg-muted object-contain"
                    fallback={
                      <>
                        <div className="bg-muted rounded-lg flex items-center justify-center h-48">
                          <Box className="h-12 w-12 text-muted-foreground/40" />
                        </div>
                        <p className="text-xs text-center text-muted-foreground">{t('mh_pc_no_3d', 'No 3D file for this part')}</p>
                      </>
                    }
                  />
                )}
                {(threeDFile || !drawing) && (
                  <Button
                    variant="outline"
                    className="w-full"
                    size="sm"
                    disabled={!threeDFile || !threeDFileUrl}
                    onClick={() => setViewerOpen(true)}
                  >
                    {t('mh_pc_open_viewer', 'Open the 3D viewer')}
                  </Button>
                )}
                {drawing && (
                  <Button variant="outline" className="w-full gap-1.5" size="sm" onClick={() => void downloadDrawing(drawing)}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {t('mh_part_download_drawing', 'Download the drawing')}
                  </Button>
                )}
              </CardContent>
            </Card>

            {/* 3D Viewer Modal */}
            {viewerOpen && threeDFile && threeDFileUrl && (
              <Suspense fallback={null}>
                <ThreeDViewerModal
                  open={viewerOpen}
                  onClose={() => setViewerOpen(false)}
                  fileUrl={threeDFileUrl}
                  fileType={threeDFile.file_type}
                  fileName={threeDFile.file_name}
                />
              </Suspense>
            )}

            {/* File Management */}
            <Card className="rounded-[10px] border-mh-rule shadow-none">
              <CardHeader className="pb-3">
                <CardTitle className="text-[16px] font-bold tracking-[-0.01em] text-mh-graphite">{t('mh_pc_files', 'Files of this part')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div
                  className={`border-[1.5px] border-dashed rounded-[10px] p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${dragActive ? 'border-mh-teal bg-mh-tint' : 'border-[#7DB9DE] bg-[#F5FAFE] hover:border-mh-teal'}`}
                  onDragEnter={handleFileDrag}
                  onDragOver={handleFileDrag}
                  onDragLeave={handleFileDrag}
                  onDrop={handleFileDrop}
                  onClick={() => document.getElementById('part-file-input')?.click()}
                >
                  {uploading ? (
                    <Loader2 className="h-8 w-8 text-primary animate-spin mb-2" />
                  ) : (
                    <Upload className="h-8 w-8 text-mh-teal mb-2" aria-hidden="true" />
                  )}
                  <p className="text-sm font-medium">{uploading ? t('mh_pc_uploading', 'Uploading') : t('mh_pc_drop', 'Drop files here')}</p>
                  <p className="text-xs text-muted-foreground mt-1">{t('mh_pc_browse', 'or click to choose them')}</p>
                  <input
                    id="part-file-input"
                    type="file"
                    multiple
                    accept={`.stl,.step,.stp,.obj,.dxf,.dwg,.pdf,.png,.jpg,.jpeg,.tiff,.iges,.igs${sketches ? SKETCH_EXTENSIONS.map((x) => `,.${x}`).join('') : ''}`}
                    className="hidden"
                    onChange={handleFileSelect}
                  />
                </div>
                {partFiles.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      {t('mh_pc_files_attached', 'Files attached: {{count}}', { count: partFiles.length })}
                    </p>
                    {partFiles.map((file) => (
                      <div
                        key={file.id}
                        className="flex items-center justify-between p-2 rounded-[8px] border border-mh-rule bg-mh-paper text-sm"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <FileText className="h-4 w-4 text-muted-foreground shrink-0" />
                          <span className="truncate font-mono text-[13px]">{file.file_name}</span>
                        </div>
                        <div className="flex items-center gap-2 ml-2">
                          <span className="text-xs text-muted-foreground whitespace-nowrap">
                            {(file.file_size / 1024).toFixed(0)} KB
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => handleDeleteFile(file)}
                            aria-label={t('mh_pc_delete_file', 'Delete {{name}}', { name: file.file_name })}
                            disabled={deletingFileId === file.id}
                          >
                            {deletingFileId === file.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">{t('mh_pc_no_files', 'No files attached yet.')}</p>
                )}
              </CardContent>
            </Card>

            {/* Save & Navigation */}
            <Button
              className="w-full"
              onClick={handleSave}
              disabled={saving}
            >
              {saving ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Save className="mr-2 h-4 w-4" />
              )}
              {saving ? t('mh_pc_saving', 'Saving') : t('mh_pc_save', 'Save changes')}
            </Button>
            <Button asChild variant="outline" className="w-full">
              <Link to={`/customer/quotes/${quoteId}`}>
                <ArrowLeft className="mr-2 h-4 w-4" />
                {t('mh_portal_back_quote', 'Back to the quote')}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
