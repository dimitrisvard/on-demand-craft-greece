import React from 'react';

interface Props {
  value: string;
  startLabel?: string;
  endLabel?: string;
}

/**
 * A turquoise dimension line with arrowheads, end ticks and a value. Use it only for a real quantity
 * (a confirmed lead time, a size), never as decoration.
 */
export function DimensionLine({ value, startLabel, endLabel }: Props) {
  return (
    <figure className="m-0" aria-label={[startLabel, value, endLabel].filter(Boolean).join(' – ')}>
      <div className="flex items-center gap-3" aria-hidden="true">
        <svg width="12" height="24" viewBox="0 0 12 24" className="shrink-0"><path d="M1 0v24M1 12l9-4v8z" stroke="#00C4C4" strokeWidth="1.5" fill="#00C4C4" /></svg>
        <span className="h-[1.5px] flex-1 bg-mh-turq" />
        <span className="font-display font-bold text-[22px] leading-none mh-figures px-2">{value}</span>
        <span className="h-[1.5px] flex-1 bg-mh-turq" />
        <svg width="12" height="24" viewBox="0 0 12 24" className="shrink-0"><path d="M11 0v24M11 12L2 8v8z" stroke="#00C4C4" strokeWidth="1.5" fill="#00C4C4" /></svg>
      </div>
      {(startLabel || endLabel) && (
        <figcaption className="flex justify-between mh-small mt-2" aria-hidden="true">
          <span>{startLabel}</span><span>{endLabel}</span>
        </figcaption>
      )}
    </figure>
  );
}
