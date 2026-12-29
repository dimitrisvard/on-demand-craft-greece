// node --test scripts/seo-audit/checks.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  articleBodyOf,
  certificationClaims,
  descriptionIssues,
  gluedSpacing,
  hasSalesBoilerplate,
  isFresh,
  malformedAnchors,
  pageFacts,
  titleIssues,
} from './checks.ts';

const PAGE = `<!doctype html><html><head><title>CNC tolerances | Microns Hub</title>
<meta name="description" content="How ISO 2768:2026 general tolerances apply to milled aluminium parts, with the four classes and typical values in a table.">
<meta name="robots" content="index,follow"><link rel="canonical" href="https://www.micronshub.eu/en/blog/x">
<link rel="alternate" hreflang="de" href="https://www.micronshub.eu/de/blog/y">
<meta property="og:image" content="https://www.micronshub.eu/og/x.png"></head><body>
<article id="seo-content" lang="en"><article><header><h1>CNC tolerances</h1></header>
<nav aria-label="breadcrumb"><a href="/en">Home</a></nav>
<p>Text, <a href="/en/blog/z" data-link="article:abc">link</a> and <img src="a.png" alt="part"><img src="b.png"></p>
<section><a href="/en/blog/related">Related</a></section><aside class="article-cta"><p><a href="/en/quote">Get a quote</a></p></aside><footer>f</footer></article>
<nav aria-label="site"><a href="/en/quote" target="_blank">Quote</a></nav></article></body></html>`;

test('pageFacts reads head and body', () => {
  const f = pageFacts(PAGE);
  assert.equal(f.title, 'CNC tolerances | Microns Hub');
  assert.equal(f.canonicals.length, 1);
  assert.deepEqual(f.hreflang, [{ lang: 'de', href: 'https://www.micronshub.eu/de/blog/y' }]);
  assert.equal(f.h1Count, 1);
  assert.equal(f.images, 2);
  assert.equal(f.imagesWithoutAlt, 1);
  assert.equal(f.ogImage, 'https://www.micronshub.eu/og/x.png');
  assert.ok(f.anchors.some((a) => a.href === '/en/quote' && a.target === '_blank'));
  assert.equal(f.anchors.find((a) => a.href === '/en/blog/z')?.dataLink, 'article:abc');
});

test('the header of the first picture changes no count of the page itself', () => {
  const header = '<div id="mh-first-header" class="mh contents"><div><a href="/login">Sign in</a></div><header><a href="/en"><img src="/lovable-uploads/a27a8329-2c4a-4b05-b1c4-b200b903617e.png" alt=""></a><nav><a href="/en/services">Capabilities</a></nav></header></div>';
  const without = pageFacts(PAGE);
  const { anchors, ...rest } = pageFacts(PAGE.replace('<body>', () => `<body>${header}`));
  assert.deepEqual(rest, Object.fromEntries(Object.entries(without).filter(([k]) => k !== 'anchors')));
  assert.deepEqual(anchors.filter((a) => a.inBody), without.anchors.filter((a) => a.inBody));
});

test('a template link to the same address as a body link is not a body link', () => {
  const page = `<html><head><title>t</title></head><body><article id="seo-content"><article><header><p>Topic: <a href="/en/blog/category/casting">Casting</a></p></header>
<div><p>See <a href="/en/blog/category/casting" data-link="page:blog/category/casting">casting articles</a>.</p></div></article></article></body></html>`;
  const f = pageFacts(page);
  const topic = f.anchors.filter((a) => a.href === '/en/blog/category/casting');
  assert.deepEqual(topic.map((a) => [a.inBody, a.dataLink]), [[false, null], [true, 'page:blog/category/casting']]);
});

test('articleBodyOf drops header, breadcrumb, related section and footer', () => {
  const body = articleBodyOf(PAGE)!;
  assert.match(body, /\/en\/blog\/z/);
  assert.doesNotMatch(body, /related|breadcrumb|<h1|\/en\/quote|article-cta/);
});

test('title and description rules', () => {
  assert.deepEqual(titleIssues('Short title | Microns Hub'), []);
  assert.deepEqual(titleIssues('A'.repeat(61)), ['TITLE_OVER_60']);
  assert.deepEqual(titleIssues('Cut title...'), ['TITLE_ELLIPSIS']);
  assert.deepEqual(descriptionIssues('x'.repeat(130) + '.'), []);
  assert.ok(descriptionIssues('x'.repeat(150) + '...').includes('DESC_ELLIPSIS'));
  assert.ok(descriptionIssues('x'.repeat(160) + 'y').includes('DESC_OVER_160'));
  assert.ok(descriptionIssues('short.').includes('DESC_UNDER_120'));
  assert.ok(descriptionIssues('x'.repeat(140)).includes('DESC_NO_END_PUNCTUATION'));
});

test('glued spacing', () => {
  assert.deepEqual(gluedSpacing('results,<a href="/x">y</a> ok'), { links: 1, bold: 0 });
  assert.deepEqual(gluedSpacing('see <a href="/x">y</a>text'), { links: 1, bold: 0 });
  assert.deepEqual(gluedSpacing('<strong>Label:</strong>Text'), { links: 0, bold: 1 });
  assert.deepEqual(gluedSpacing('results, <a href="/x">y</a>. <strong>L:</strong> T (<a href="/z">z</a>)'), { links: 0, bold: 0 });
});

test('sales boilerplate and certificate claims', () => {
  assert.ok(hasSalesBoilerplate('<p>For high-precision results, <a href="/en/quote">get a quote</a> from Microns Hub.</p>'));
  assert.ok(!hasSalesBoilerplate('<p>Tolerances follow ISO 2768.</p>'));
  assert.ok(hasSalesBoilerplate('<p>Für hochpräzise Ergebnisse <a href="/de/quote" data-link="page:quote">Angebot in 24 Stunden</a> von Microns Hub.</p>'));
  assert.ok(!hasSalesBoilerplate('<p>Holes are drilled first. Then <a href="/de/quote">ask</a> us.</p>'));
  assert.equal(certificationClaims('<p>Our ISO 9001-certified facility checks every part.</p>').length, 1);
  assert.equal(certificationClaims('<p>ISO 9001 is a quality management standard used by many suppliers.</p>').length, 0);
});

test('an article is fresh for a day after its publication, a page without a date never', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(pageFacts('<script type="application/ld+json">{"datePublished": "2026-12-24T06:00:00Z"}</script>').published, '2026-12-24T06:00:00Z');
  assert.equal(isFresh({ published: '2026-12-24T06:00:00Z' }, now), true);
  assert.equal(isFresh({ published: '2026-12-23T06:00:00Z' }, now), false);
  assert.equal(isFresh({ published: null }, now), false);
  assert.equal(isFresh({ published: 'soon' }, now), false);
});

test('malformed anchors', () => {
  assert.equal(malformedAnchors('<a href="/a">x</a> <a href="/b">y</a>'), 0);
  assert.equal(malformedAnchors('<a href="/a">x <a href="/b">y</a>'), 1);
  assert.equal(malformedAnchors('<a href="/a">never closed'), 1);
});
