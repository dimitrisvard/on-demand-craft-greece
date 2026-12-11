# Images: what can be used

Inventory of `public/lovable-uploads` (208 base images, viewed one by one on 11 December 2026).

## Usable: Microns Hub's own workshop photos (148)

- `milling-turning-1 … 61.jpg` (CNC milling and turning, mostly phone photos 1512 x 2016; 58 and 60 are only 320 x 240)
- `sheet-metal-fabrication-1 … 83.jpg` (laser cut, bent and welded sheet parts)
- `injection-molding-1.jpeg`, `injection-molding-2 … 4.jpg` (moulds and moulded parts)

All 148 have an 800 px WebP copy under `public/images/workshop/<name>-800.webp` (5 MB in total) and
are listed with width, height and process in `src/design/photos.ts` (`WORKSHOP_PHOTOS`), ready for the
Phase 3 `PartGallery` and `Image` components. Originals are untouched.

Service heroes (16:10 crops, 800 and 1600 px WebP, `public/images/workshop/<service>-hero-*.webp`):

| Service | Photo | Replaces (stock) |
|---|---|---|
| CNC machining | milling-turning-47 (turned shaft with flanges) | 200d9297… stock CNC picture |
| Sheet metal | sheet-metal-fabrication-28 (welded stainless trays) | f6ea9e7f… stock laser picture |
| Injection moulding | injection-molding-2 (bottle mould halves) | b31d113f… mould-in-hands stock |
| Surface finishing | milling-turning-41 (polished stainless blade) | e4960d66… grinder stock |
| Rapid prototyping | milling-turning-15 (machined POM prototype) | SolidWorks screenshot |
| 3D printing | unchanged (no own photo yet, manual item M-14) | |

Wired in `src/lib/service-images.ts` (React), `middleware/services.ts` (Worker HTML and Service JSON-LD)
and `src/components/home/data.ts`.

## Not usable

- Third-party brand logos used as "trusted by": Boeing (3332eeec, 5927e3e8), Tesla (45ba3275, d8de4d90),
  Medtronic (505bb5db, aa09169f), Siemens (6ebb1a39, b47b85f4), Shell (719284b6, ae609ff1), Samsung (7de98e21).
  Showing them implies a customer relationship; only with written confirmation (FACTS F-15).
- Stock illustrations: 16c64550, 62890655, f239043e, d6fe3791, e684a8c7, 57e91610, 419601d6.
- Stock photos that do not show manufacturing: cosmetics (af68ca9b), rocket (b8cf7ba7), chalkboard (3039d310),
  circuit boards (36866bc4, 5e121727), wind farm (826bb430), `medical-industry`, `aerospace-and-defence`.

## Logos (own)

196dd7e3, 1dfbeb95, a27a8329 (the default og:image), d92d3c7a.
