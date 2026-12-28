// Process, material, grade, thickness, finish and tolerance of a part, in the "Edit Item" dialog of the request page.
// The rules are in partSpec.ts. English, like the rest of the dashboard.
import { Input } from '@/components/ui/input';
import { FINISH_OPTIONS, gradeOptions, MATERIAL_OPTIONS, PROCESS_OPTIONS, TOLERANCE_OPTIONS, type Option, type PartSpec } from './partSpec';

const SELECT = 'h-10 w-full rounded-md border border-input bg-background px-3 text-sm';

function Choice({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: readonly Option[]; onChange: (v: string) => void }) {
  const known = value === '' || options.some((o) => o.value === value);
  return (
    <div className="grid gap-2">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={SELECT} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Not given</option>
        {!known && <option value={value}>{value}</option>}
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

export function PartSpecFields({ spec, onChange }: { spec: PartSpec; onChange: (next: PartSpec) => void }) {
  const grades = gradeOptions(spec.material);
  const shownGrade = grades.find((g) => g.value === spec.grade)?.label ?? spec.grade;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Choice id="edit_process" label="Process" value={spec.process} options={PROCESS_OPTIONS} onChange={(process) => onChange({ ...spec, process })} />
      <Choice id="edit_material" label="Material" value={spec.material} options={MATERIAL_OPTIONS} onChange={(material) => onChange({ ...spec, material, grade: material === 'not-sure' ? 'not-sure' : '' })} />
      <div className="grid gap-2">
        <label htmlFor="edit_grade">Grade</label>
        <Input id="edit_grade" list="edit_grades" value={shownGrade} placeholder="Choose or type one" autoComplete="off"
          onChange={(e) => onChange({ ...spec, grade: grades.find((g) => g.label === e.target.value)?.value ?? e.target.value })} />
        <datalist id="edit_grades">{grades.map((g) => <option key={g.value} value={g.label} />)}</datalist>
      </div>
      <div className="grid gap-2">
        <label htmlFor="edit_thickness">Sheet thickness (mm)</label>
        <Input id="edit_thickness" inputMode="decimal" value={spec.thickness} onChange={(e) => onChange({ ...spec, thickness: e.target.value })} />
      </div>
      <Choice id="edit_finish" label="Finish" value={spec.finish} options={FINISH_OPTIONS} onChange={(finish) => onChange({ ...spec, finish: finish || 'none' })} />
      <Choice id="edit_tolerance" label="Tolerance" value={spec.tolerance} options={TOLERANCE_OPTIONS} onChange={(tolerance) => onChange({ ...spec, tolerance })} />
    </div>
  );
}
