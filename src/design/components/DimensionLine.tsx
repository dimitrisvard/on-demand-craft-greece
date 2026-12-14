import React from 'react';

interface Props {
  value: string;
  startLabel?: string;
  endLabel?: string;
}

/**
 * A dashed dimension line with the value in Fira Code between two labels (light blue on navy, blue on light
 * grounds). Use it only for a real quantity (a confirmed lead time, a size), never as decoration.
 */
export function DimensionLine({ value, startLabel, endLabel }: Props) {
  const dash = 'h-[2px] flex-1 bg-[repeating-linear-gradient(90deg,currentColor_0_10px,transparent_10px_16px)]';
  return (
    <figure className="m-0" aria-label={[startLabel, value, endLabel].filter(Boolean).join(' – ')}>
      <div className="flex items-center gap-3 text-[14px] text-mh-muted [.mh-dark_&]:text-[#CBD5E1]" aria-hidden="true">
        {startLabel && <span className="shrink-0">{startLabel}</span>}
        <span className={`${dash} text-mh-teal [.mh-dark_&]:text-[#7DD3FC]`} />
        <span className="mh-mono shrink-0 rounded-md border border-mh-rule bg-white px-2.5 py-1 text-[14px] font-semibold text-mh-graphite [.mh-dark_&]:border-white/20 [.mh-dark_&]:bg-white/5 [.mh-dark_&]:text-white">{value}</span>
        <span className={`${dash} text-mh-teal [.mh-dark_&]:text-[#7DD3FC]`} />
        {endLabel && <span className="shrink-0">{endLabel}</span>}
      </div>
    </figure>
  );
}
