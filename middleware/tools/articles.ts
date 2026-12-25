// The one tool that fits the topic of an article (roadmap WP 10.4), by the article's translation id, so every language of
// the article gets the same link. The article page (Worker: renderers/blogArticle.ts, React: src/pages/BlogPost.tsx)
// prints it in the block below the text, only while the tool is live. A new article: add its translation id.
import type { ToolId } from './slugs';

export const ARTICLE_TOOLS: Readonly<Record<string, ToolId>> = {
  '1368b98d-6632-4281-879a-5bb1064b4967': 'bend-allowance', // k-factor-explained-calculating-bend-allowances-for-precision-sheet-metal
  '7c625869-60de-407e-952a-04a1c8a44269': 'bend-allowance', // tolerance-stacking-in-multi-bend-parts-cumulative-error-budgets
  '73cc5145-8f31-4707-94c7-275d56f3b5b9': 'press-brake-force', // spring-back-compensation-overbending-strategies-for-stainless-steel
  '954cd63f-4bcd-4986-9502-06bc8ae159b9': 'press-brake-force', // sheet-metal-prototyping-brake-forming-vs-hydroforming-for-low-volume
  'a442207e-1c8c-47f2-9590-122b666c8c7a': 'minimum-bend-radius', // minimum-bend-radii-avoiding-cracks-in-aluminum-5052-vs-6061
  '9c560c5d-09b6-4efd-a8f4-b99883b2461c': 'minimum-bend-radius', // sheet-metal-grain-direction-how-it-affects-bending-strength
  '8905735d-3a62-49a7-81b7-0bb780987fa6': 'minimum-bend-radius', // corner-relief-designs-rectangular-vs-circular-reliefs-for-clean-bends
  '547f3f49-54c3-4258-bb80-1050ae196931': 'sheet-weight', // nesting-strategies-how-part-geometry-affects-material-waste-cost
  '783fd22a-cd7f-4e1d-9db5-c06ca8364010': 'laser-cutting-cost', // fiber-laser-vs-co2-laser-cut-quality-differences-in-reflective-metals
  '7da04141-e343-48ce-a396-6a2bd619c999': 'laser-cutting-cost', // punching-vs-laser-cutting-when-tooling-up-makes-sense
  'ffcf3e84-ad2b-4439-829d-7b8f10ec3048': 'laser-cutting-cost', // laser-cutting-vs-waterjet-choosing-the-right-method-for-thick-plate
  'cb78cb82-5107-4faa-b015-0ad788afdbf7': 'fits-tolerances', // cnc-boring-achieving-h7-tolerance-on-large-diameter-holes
  '1000dd8f-2119-4299-85df-d89cf44900e9': 'fits-tolerances', // achieving-0-005mm-a-designer-s-guide-to-tight-tolerance-machining
  '0f63f93c-2dff-4e82-a0df-057646b140de': 'thermal-expansion', // pom-c-vs-nylon-6-6-dimensional-stability-in-precision-bushings
  'd25f251d-568f-477e-a8c8-626d37a9ea83': 'thread-chart', // the-truth-about-cnc-thread-milling-vs-tapping-for-hardened-steels
  '2b3b7faa-42ff-470d-9e7f-ece71b79f89f': 'general-tolerances', // geometric-dimensioning-and-tolerancing-gd-t-communicating-intent-to-machine-shops
  'e623ef61-8872-477a-a3b5-d5a5ce6f7b11': 'gauge-inch-converter', // welding-thin-gauge-stainless-tig-pulse-settings-to-prevent-burn-through
  '7e7aace4-b7f0-481b-86b2-598f09b06db2': 'surface-roughness', // surface-roughness-ra-what-0-8-m-looks-like-vs-3-2-m
  'c27bc2ac-1e2e-417a-a97b-15797f6e176c': 'cutting-speed', // high-speed-machining-hsm-surface-finish-benefits-for-aluminum-molds
  '014bbaae-6002-4453-8de0-dc13a79a8d7b': 'cutting-speed', // trochoidal-milling-constant-engagement-strategies-for-slotting
  '5a0eeb35-36ef-4900-ad43-94b633a90066': 'cutting-speed', // adaptive-clearing-toolpaths-reducing-cycle-time-in-hardened-steel-pockets
  '4bb4b1dc-41a1-43ef-8b90-684f5398bb19': 'hardness-conversion', // nitriding-increasing-surface-hardness-without-quenching-distortion
  '31588333-dc7a-471e-930d-c1ff05c86cab': 'hardness-conversion', // tool-steel-selection-d2-vs-a2-for-stamping-dies
  '5f517fc0-da06-4f31-b76f-6a510904f520': 'hardness-conversion', // heat-treatment-of-17-4-ph-stainless-h900-vs-h1150-conditions
  '69dae789-3b62-4ee1-9330-6afdfbf5250a': 'screw-holes', // countersink-vs-counterbore-in-sheet-metal-when-flush-fasteners-matter
  '59538c31-a4f4-4f7a-aaf5-0c4cef957487': 'surface-area', // powder-coating-sheet-metal-accounting-for-thickness-build-up-in-tolerances
  '9b1fc438-affe-45da-bd5b-f4799e34caa1': 'surface-area', // anodizing-types-type-ii-color-vs-type-iii-hardcoat-durability
  'e782aec0-4ce2-48f3-9362-4c5b9d9a9803': 'surface-area', // zinc-nickel-plating-why-automotive-oems-are-abandoning-cadmium
  '38d3efe4-4889-4e46-9ee3-26b236eddbe6': 'price-break', // die-casting-vs-cnc-machining-where-is-the-price-break-even-point
  'a4a9990f-632e-4343-aa2a-11880489cc12': 'price-break', // prototype-to-production-fixturing-scaling-from-vise-to-custom-hydraulic-clamps
  '7d48c466-092b-4e6c-90d9-f4b2fcc0b478': 'price-range', // cnc-machining-cost-drivers-7-design-tweaks-to-reduce-part-price-by-30
  '16fc4c26-ad57-4d3a-9028-44dac2289b68': 'materials-table', // aluminum-6061-t6-vs-7075-t6-when-to-pay-for-the-extra-strength
  '7c224b47-5517-4f87-8cf4-109df208fee5': 'materials-table', // stainless-steel-304-vs-316l-the-marine-environment-test
  '52770caa-335e-4b53-b8d5-7b748252cc39': 'materials-table', // aluminum-2024-t3-vs-6082-t6-structural-choices-for-european-markets
};

/** The live tool for the article, or null. */
export function articleTool(translationId: string | null | undefined, live: readonly ToolId[]): ToolId | null {
  const id = translationId ? ARTICLE_TOOLS[translationId.toLowerCase()] : undefined;
  return id && live.includes(id) ? id : null;
}
