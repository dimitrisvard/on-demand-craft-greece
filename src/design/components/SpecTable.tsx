import React from 'react';
import './SpecTable.css';

export interface SpecColumn { key: string; header: string }
export type SpecRow = Record<string, React.ReactNode> & { id?: string };

/**
 * Specification table in a white card: slate header row in small uppercase, hairline row rules, tabular
 * figures, first column sticky when the table scrolls sideways. Below 768px every row becomes a small card
 * (first column as its heading, the other columns as label and value), so nothing scrolls.
 */
export function SpecTable({ columns, rows, caption }: { columns: SpecColumn[]; rows: SpecRow[]; caption?: string }) {
  if (!rows.length || !columns.length) return null;
  const [first, ...rest] = columns;
  const present = (v: React.ReactNode) => v !== null && v !== undefined && v !== '';
  return (
    <div>
      <div className="mh-spec-wrap hidden md:block overflow-x-auto">
        <table className="mh-spec w-full border-collapse text-left mh-figures">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr>
              {columns.map((c, i) => (
                <th key={c.key} scope="col" className={`align-bottom ${i === 0 ? 'sticky left-0' : ''}`}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={r.id ?? ri}>
                <th scope="row" className="sticky left-0 align-top">{r[first.key]}</th>
                {rest.map((c) => <td key={c.key} className="align-top">{r[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden grid gap-3 list-none m-0 p-0">
        {rows.map((r, ri) => (
          <li key={r.id ?? ri} className="mh-card p-4">
            <p className="m-0 font-bold text-[17px] text-mh-graphite">{r[first.key]}</p>
            <dl className="m-0 mt-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 [&>div:last-child:nth-child(odd)]:col-span-2">
              {rest.filter((c) => present(r[c.key])).map((c) => (
                <div key={c.key} className="min-w-0 [overflow-wrap:break-word] hyphens-auto">
                  <dt className="text-[12px] leading-[1.4] font-bold uppercase tracking-[0.06em] text-mh-muted">{c.header}</dt>
                  <dd className="m-0 mt-0.5 text-[15.5px] text-mh-slate">{r[c.key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
