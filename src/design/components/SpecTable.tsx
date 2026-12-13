import React from 'react';
import './SpecTable.css';

export interface SpecColumn { key: string; header: string }
export type SpecRow = Record<string, React.ReactNode> & { id?: string };

/**
 * Specification table: sentence-case headers over a 1.5px graphite rule, hairline row rules, tabular
 * figures, first column sticky when the table scrolls sideways. Below 768px every row becomes a ruled
 * block (first column as its heading, the other columns as label and value), so nothing scrolls.
 */
export function SpecTable({ columns, rows, caption }: { columns: SpecColumn[]; rows: SpecRow[]; caption?: string }) {
  if (!rows.length || !columns.length) return null;
  const [first, ...rest] = columns;
  const present = (v: React.ReactNode) => v !== null && v !== undefined && v !== '';
  return (
    <div>
      <div className="hidden md:block overflow-x-auto">
        <table className="mh-spec w-full border-collapse text-left mh-figures">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b-[1.5px] border-mh-graphite">
              {columns.map((c, i) => (
                <th key={c.key} scope="col" className={`py-3 pr-6 pl-0 text-[15px] font-bold align-bottom ${i === 0 ? 'sticky left-0 bg-white' : ''}`}>{c.header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={r.id ?? ri} className="border-b border-mh-rule">
                <th scope="row" className="sticky left-0 bg-white py-3 pr-6 pl-0 font-semibold align-top text-[16px]">{r[first.key]}</th>
                {rest.map((c) => <td key={c.key} className="py-3 pr-6 align-top text-[16px]">{r[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="md:hidden mh-ruled">
        {rows.map((r, ri) => (
          <li key={r.id ?? ri} className="py-4">
            <p className="m-0 font-bold text-[17px]">{r[first.key]}</p>
            <dl className="m-0 mt-2 grid gap-1.5">
              {rest.filter((c) => present(r[c.key])).map((c) => (
                <div key={c.key}>
                  <dt className="mh-small mh-muted">{c.header}</dt>
                  <dd className="m-0 text-[16px]">{r[c.key]}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </div>
  );
}
