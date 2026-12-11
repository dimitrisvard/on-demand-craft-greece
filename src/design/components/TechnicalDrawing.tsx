import React from 'react';

/**
 * Dimensioned drawing of a bent sheet-metal bracket (104 x 60 x 54 mm, t = 3, two Ø14 holes at 44 and 38),
 * drawn from real geometry: top view, side view and an isometric. Graphite outlines, turquoise dimensions.
 * Below 600px the simpler single view is shown. Decorative for screen readers; the title block carries the facts.
 */
const G = '#23282B';
const T = '#00C4C4';

function Arrow({ x, y, dir }: { x: number; y: number; dir: 'l' | 'r' | 'u' | 'd' }) {
  const p = { l: `${x},${y} ${x + 7},${y - 3} ${x + 7},${y + 3}`, r: `${x},${y} ${x - 7},${y - 3} ${x - 7},${y + 3}`,
    u: `${x},${y} ${x - 3},${y + 7} ${x + 3},${y + 7}`, d: `${x},${y} ${x - 3},${y - 7} ${x + 3},${y - 7}` }[dir];
  return <polygon points={p} fill={T} />;
}

function TopView() {
  // Plate 230 x 132 px for 104 x 60 mm (scale ~2.2).
  return (
    <g fontFamily="'Sofia Sans Condensed Variable', Bahnschrift, sans-serif" fontWeight={700} fontSize={12} fill={G}>
      <rect x={60} y={230} width={230} height={132} fill="none" stroke={G} strokeWidth={1.5} />
      <line x1={66} y1={230} x2={66} y2={362} stroke={G} strokeWidth={1} />
      <circle cx={157} cy={296} r={15.5} fill="none" stroke={G} strokeWidth={1.5} />
      <circle cx={241} cy={296} r={15.5} fill="none" stroke={G} strokeWidth={1.5} />
      <line x1={130} y1={296} x2={270} y2={296} stroke={T} strokeWidth={0.8} strokeDasharray="8 3 2 3" />
      <line x1={157} y1={272} x2={157} y2={320} stroke={T} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
      <line x1={241} y1={272} x2={241} y2={320} stroke={T} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
      {/* 104 ±0.1 */}
      <line x1={60} y1={366} x2={60} y2={398} stroke={T} strokeWidth={1} />
      <line x1={290} y1={366} x2={290} y2={398} stroke={T} strokeWidth={1} />
      <line x1={60} y1={390} x2={290} y2={390} stroke={T} strokeWidth={1} />
      <Arrow x={60} y={390} dir="l" /><Arrow x={290} y={390} dir="r" />
      <rect x={150} y={381} width={50} height={14} fill="#fff" /><text x={175} y={392} textAnchor="middle">104 ±0.1</text>
      {/* 44 and 38 */}
      <line x1={60} y1={226} x2={60} y2={194} stroke={T} strokeWidth={1} />
      <line x1={157} y1={276} x2={157} y2={194} stroke={T} strokeWidth={1} />
      <line x1={241} y1={276} x2={241} y2={194} stroke={T} strokeWidth={1} />
      <line x1={60} y1={204} x2={241} y2={204} stroke={T} strokeWidth={1} />
      <Arrow x={60} y={204} dir="l" /><Arrow x={157} y={204} dir="r" /><Arrow x={157} y={204} dir="l" /><Arrow x={241} y={204} dir="r" />
      <text x={108} y={198} textAnchor="middle">44</text><text x={199} y={198} textAnchor="middle">38</text>
      {/* 60 */}
      <line x1={294} y1={230} x2={326} y2={230} stroke={T} strokeWidth={1} />
      <line x1={294} y1={362} x2={326} y2={362} stroke={T} strokeWidth={1} />
      <line x1={318} y1={230} x2={318} y2={362} stroke={T} strokeWidth={1} />
      <Arrow x={318} y={230} dir="u" /><Arrow x={318} y={362} dir="d" />
      <text x={0} y={0} transform="translate(312 296) rotate(90)" textAnchor="middle">60</text>
      {/* 2x Ø14 leader */}
      <polyline points="146,307 128,321 84,321" fill="none" stroke={T} strokeWidth={1} />
      <text x={86} y={316}>2× Ø14</text>
    </g>
  );
}

export function TechnicalDrawing() {
  return (
    <div aria-hidden="true">
      <svg className="hidden min-[600px]:block w-full h-auto" viewBox="0 0 560 420" role="presentation">
        <g fontFamily="'Sofia Sans Condensed Variable', Bahnschrift, sans-serif" fontWeight={700} fontSize={12} fill={G}>
          {/* Side view: L profile, 104 long, 54 high, t = 3 */}
          <polyline points="60,40 60,160 290,160 290,153 67,153 67,40 60,40" fill="none" stroke={G} strokeWidth={1.5} />
          <line x1={157} y1={136} x2={157} y2={172} stroke={T} strokeWidth={0.8} strokeDasharray="5 3 2 3" />
          <line x1={241} y1={136} x2={241} y2={172} stroke={T} strokeWidth={0.8} strokeDasharray="5 3 2 3" />
          <line x1={56} y1={40} x2={28} y2={40} stroke={T} strokeWidth={1} />
          <line x1={56} y1={160} x2={28} y2={160} stroke={T} strokeWidth={1} />
          <line x1={36} y1={40} x2={36} y2={160} stroke={T} strokeWidth={1} />
          <Arrow x={36} y={40} dir="u" /><Arrow x={36} y={160} dir="d" />
          <text x={0} y={0} transform="translate(30 100) rotate(-90)" textAnchor="middle">54</text>
          <polyline points="272,152 284,132 322,132" fill="none" stroke={T} strokeWidth={1} />
          <text x={288} y={127}>t = 3</text>
        </g>
        <TopView />
        {/* Isometric */}
        <g stroke={G} strokeWidth={1.5} strokeLinejoin="round">
          <polygon points="400,150 460,118 460,212 400,244" fill="#EBF0F0" />
          <polygon points="400,244 460,212 552,262 492,294" fill="#fff" />
          <polygon points="400,244 400,250 492,300 492,294" fill="#C5CCCE" />
          <polygon points="492,294 552,262 552,268 492,300" fill="#C5CCCE" />
          <polygon points="400,150 404,148 404,240 400,244" fill="#C5CCCE" />
          <ellipse cx={430} cy={178} rx={7} ry={10} fill="#8A9498" transform="rotate(-28 430 178)" />
          <ellipse cx={476} cy={240} rx={10} ry={5.5} fill="#8A9498" />
          <ellipse cx={514} cy={260} rx={10} ry={5.5} fill="#8A9498" />
        </g>
      </svg>
      <svg className="block min-[600px]:hidden w-full h-auto" viewBox="40 180 300 230" role="presentation">
        <TopView />
      </svg>
    </div>
  );
}
