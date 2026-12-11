import React from 'react';
import {
  MhButton, SectionHeading, DimensionLine, StatusMark, TitleBlock, HeroSheet, CapabilityList, ProcessSteps,
  PartGallery, FaqList, CtaBand, RuledLinks, SiteHeader, SiteFooter,
} from '@/design';

/**
 * Review page for the design system (rebuild Phase 3): every component with sample content, so the
 * owner can check them at 390, 768 and 1440 px. Static sample data only; nothing here is shipped copy.
 */
export default function DesignSystemPage() {
  const swatches: [string, string][] = [
    ['Sheet', '#FFFFFF'], ['Desk', '#EBF0F0'], ['Graphite', '#23282B'], ['Turquoise (annotation)', '#00C4C4'],
    ['Teal (text, focus)', '#007C7C'], ['Action', '#FF5722'], ['Rule', '#C5CCCE'], ['Control border', '#8A9498'], ['Muted text', '#5A6367'],
  ];
  return (
    <div className="mh bg-white">
      <SiteHeader />
      <main id="main">
        <section className="mh-section"><div className="mh-wrap">
          <h1 className="mh-h1">Design system</h1>
          <p className="mh-intro">Components of the Microns Hub redesign. Reference: docs/rebuild/mockups.</p>
        </div></section>

        <section className="pb-16"><div className="mh-wrap">
          <SectionHeading title="Colour" />
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-6 list-none m-0 p-0">
            {swatches.map(([n, c]) => (
              <li key={c}><div className="h-16 border border-mh-rule" style={{ background: c }} /><p className="mh-small m-0 mt-2">{n}<br /><span className="mh-muted">{c}</span></p></li>
            ))}
          </ul>
        </div></section>

        <section className="pb-16"><div className="mh-wrap space-y-4">
          <SectionHeading title="Type" />
          <p className="mh-h1-home m-0">Home headline</p>
          <p className="mh-h1 m-0">Page headline</p>
          <p className="mh-h2 m-0">Section heading</p>
          <p className="mh-h3 m-0">Sub-heading</p>
          <p className="m-0">Body text, 17/27. Maximum line length about 68 characters, with tabular figures in specifications: 104 ±0.1 mm.</p>
          <p className="mh-small m-0">Small text, 14/21.</p>
          <p className="m-0"><a href="#main" className="mh-link">A text link</a></p>
        </div></section>

        <section className="pb-16"><div className="mh-wrap">
          <SectionHeading title="Buttons and status" />
          <div className="flex flex-wrap gap-3 mb-6"><MhButton>Get a quote</MhButton><MhButton variant="outline">See what we make</MhButton><MhButton size="sm">Small</MhButton></div>
          <div className="flex flex-wrap gap-6"><StatusMark tone="ok">Delivered</StatusMark><StatusMark tone="warning">Quote expires in 2 days</StatusMark><StatusMark tone="problem">Upload failed</StatusMark><StatusMark tone="info">In review</StatusMark></div>
        </div></section>

        <HeroSheet title="Custom parts, made to your drawing" lead="Sample lead sentence for the hero sheet."
          actions={<><MhButton>Get a quote</MhButton><MhButton variant="outline">Outline</MhButton></>}
          cells={[{ label: 'Drawn by', value: 'You' }, { label: 'Checked by', value: 'An engineer' }, { label: 'Made in', value: 'Europe' }, { label: 'Hidden when unconfirmed', value: null }]} />

        <section className="mh-section"><div className="mh-wrap space-y-12">
          <div><SectionHeading title="Title block" /><TitleBlock cells={[{ label: 'Processes', value: '3-, 4- and 5-axis milling' }, { label: 'Quantity', value: 'From 1 part' }, { label: 'Largest part', value: 'Sample value' }]} /></div>
          <div><SectionHeading title="Dimension line" intro="Only for a real quantity." /><DimensionLine value="Sample value" startLabel="Order confirmed" endLabel="Parts at your door" /></div>
          <div><SectionHeading title="Capability rows" /><CapabilityList linkLabel="Details" items={[{ to: '#', name: 'CNC machining', summary: 'Milled and turned parts.' }, { to: '#a', name: 'Sheet metal', summary: 'Cut, bent and welded parts.' }]} /></div>
          <div><SectionHeading title="Process steps" /><ProcessSteps steps={[{ title: 'Send your files', text: 'One' }, { title: 'Get your quote', text: 'Two' }, { title: 'We make and inspect', text: 'Three' }, { title: 'Parts arrive', text: 'Four' }]} /></div>
          <div><SectionHeading title="Part gallery" /><PartGallery items={[{ photo: 'milling-turning-47', caption: 'Turned shaft assembly' }, { photo: 'sheet-metal-fabrication-28', caption: 'Bent sheet-metal trays' }, { photo: 'missing-photo', caption: 'Placeholder when a photo is missing' }]} /></div>
          <div><SectionHeading title="Ruled links" /><RuledLinks items={[{ to: '#', label: 'A guide title', action: 'Read' }, { to: '#b', label: 'Another guide', meta: 'Tolerances', action: 'Read' }]} /></div>
          <div><SectionHeading title="FAQ" /><FaqList items={[{ q: 'A question?', a: 'The answer stays in the DOM when closed.' }, { q: 'Second question?', a: 'Second answer.' }]} /></div>
        </div></section>

        <CtaBand title="Have a drawing ready?" text="Sample sentence." actions={<><MhButton>Get a quote</MhButton><MhButton variant="outline">Talk to an engineer</MhButton></>} />
      </main>
      <SiteFooter />
    </div>
  );
}
