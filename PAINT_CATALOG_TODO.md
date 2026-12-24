# Paint catalog: to-do and source research

Research started: 2026-09-26. This is a source register and implementation checklist, not an imported or complete paint database.

Chart transcriptions: **1,277 paint records across eight ranges**, plus 23 separate auxiliaries and two quarantined ambiguous entries, now live in [catalog/paints/staging](catalog/paints/staging). See the [research-data README](catalog/paints/README.md), [source manifest](catalog/paints/sources.json) and [review record](catalog/paints/review.json). All eight extracted charts were visually checked; the data is not yet released or connected to user inventory.

## Requested ranges

**Display-colour update (2026-09-27):** 1,277 approximate PDF-derived hex swatches are now connected to paint and recipe displays, without importing inventory. All eight requested ranges have PDF sources. Seven other built-in companies have no researched PDF. See [coverage, missing sources and sampling limitations](PAINT_PDF_COVERAGE.md). Full reference-catalog identity/linking work below remains open.

Completion means reviewed reference data is available in the app, not merely that a chart was found. All eight remain open.

| Done | Company / brand | Range | Initial source status |
| --- | --- | --- | --- |
| [ ] | Monument Hobbies | PRO Acryl | 144 paints and one medium extracted; 1-Step and Expert Artist excluded. |
| [ ] | Games Workshop / Citadel | Citadel Colour / Warhammer Colour | 271 paints and four auxiliaries transcribed; no Air or sprays in this chart extraction. |
| [ ] | Vallejo | Game Color | 129 paints extracted and chart-checked; printed numbering discrepancy recorded. |
| [ ] | Vallejo | Model Color | 204 paints extracted and chart-checked; later-release reconciliation pending. |
| [ ] | Vallejo | Metal Color | 17 paints extracted from the 2026 catalog; primer and varnish separated. |
| [ ] | Two Thin Coats | Two Thin Coats | 176 paints, two auxiliaries, two ambiguous Overlord Brass entries quarantined. |
| [ ] | The Army Painter | Warpaints Fanatic | 210 paints extracted and chart-checked; six auxiliaries separated; codes pending. |
| [ ] | The Army Painter | Warpaints Air | 126 paints and eight auxiliaries visually transcribed; codes pending. |

## PDF-first source register

Prefer manufacturer charts, then manufacturer product listings to fill gaps. A URL folder date, search-engine date, or CDN timestamp is not proof of the document's publication date or present-day completeness. Extraction and visual transcription checks are complete for the scoped chart sections of all eight ranges; current-range and release checks are not.

### 1. Monument Hobbies / PRO Acryl

- [x] Find the [official colour brochure page](https://monumenthobbies.com/pages/color-brochure), also available on the [official EU site](https://monumenthobbies.eu/pages/color-brochure).
- The page links three Google Drive PDFs: Paint List (1.6 MB), Paint Sets (1.3 MB), and Paint Hues (1.4 MB). Use Paint List as the primary candidate; sets and hue groupings are supplementary, not additional paint identities.
- [x] Retrieve the manufacturer-linked Paint List PDF and inspect its layout. A direct download succeeded after the web reader failed. It has one tall page and duplicated text layers; revision is unknown and exact bytes are hash-pinned.
- [ ] Reconcile against official singles, Signature Series and other PRO Acryl releases. Explicitly identify whether 1-Step is included; do not silently merge it with regular acrylics.
- [x] Extract and visually check 144 paints plus one medium. Deduplicate outlined labels; preserve printed codes and section names. Exclude 1-Step, Expert Artist Acrylics, primers, basing and pigments from this batch.
- [ ] Decide whether Expert Acrylics, primers, mediums and other non-colour products belong in a later expansion. Initial working scope is PRO Acryl miniature paints.

### 2. Citadel / Games Workshop

- [x] Locate an [official English 2025 gift-guide PDF containing the paint checklist](https://assets.warhammer-community.com/warhammer_christmas_gift_guide_2025-ab0gbw34xo-t3umfix5so.pdf). The initial reader failed; subsequent direct download and visual inspection succeeded.
- [x] Retrieve the 42-page PDF and locate the charts on PDF pages 22-23.
- [x] Visually transcribe 271 paints plus four auxiliaries from Base, Layer, Shade, Contrast, Dry and Technical panels; distinguish same-name paints by type.
- [ ] Check those categories plus Air and sprays against current official listings. Air and sprays are not included in the staged chart extraction.
- [ ] Obtain product identifiers from official product pages where the chart supplies names only; preserve type/subrange so duplicate names do not collide.
- [ ] Support both Citadel and Warhammer Colour as searchable brand aliases without duplicating products. GW's [6 March 2026 announcement](https://www.warhammer-community.com/en-gb/articles/okgv4njl/citadel-colour-is-becoming-warhammer-colour/) describes a branding change with the same paints; a brand rename alone is not evidence of a formula change.
- [ ] Check releases after the 2025 chart. Keep genuine discontinued/formulation variants distinguishable when supported by evidence.

### 3. Vallejo Game Color

- [x] Locate [CC266 Game Color, 2025 PDF](https://acrylicosvallejo.com/wp-content/uploads/2025/09/CC266-Game_Color.pdf). The indexed title says Rev03 while indexed footer text says R02: inspect the document before assigning a revision. Direct reading failed because the file exceeds the web reader's size limit.
- Earlier official comparison source: [2023 CC266 Rev01](https://www.vallejoacrylics.com/wp-content/uploads/2023/09/CC266-Game_Color-NewIC-Rev01-1.pdf). Do not use it as a current master by default.
- [x] Extract and visually check 129 Game Color paints, including metallics, inks, washes, fluorescent and special-effect paints. Direct downloading bypassed the web reader's size limit. Printed footer: CC266 R02; metadata title: Rev03. Two distinct products print position 51, with position 80 absent; product codes remain the identifiers.
- [ ] Exclude Xpress Color from this requested range even if it shares the brochure; track it as a separate future range. Do not import equivalent Citadel/Game Air names from comparison columns as Game Color products.
- [ ] Preserve older formulations/aliases separately rather than overwriting them with newer chart names.

### 4. Vallejo Model Color

- [x] Open [CC329 R00 Model Color, 2024 PDF](https://acrylicosvallejo.com/wp-content/uploads/2024/03/CC329-R00-Model-Color-NewIC.pdf), two pages. Names and printed references are extractable; the same document also contains combinations and equivalences.
- [x] Extract only the Model Color chart and visually check its 204 code/name pairs. Codes such as `70.951` remain strings; display-position numbers are not product codes. Auxiliaries and Liquid Metal are excluded.
- [ ] Reconcile with the newer [official 2026 catalog](https://acrylicosvallejo.com/wp-content/uploads/2025/10/Catalogo_2026-R02.pdf), now downloaded and used for Metal Color; Model Color comparison remains open.
- [ ] Keep [CC070 Rev18, 2021 PDF](https://acrylicosvallejo.com/wp-content/uploads/2021/09/CC070-Model_Color-Rev18-baja.pdf) as a legacy comparison only. Do not silently combine editions or import Model Air equivalence columns as Model Color paints.

### 5. Vallejo Metal Color

- [x] Open the official [CC069 Rev01 PDF](https://acrylicosvallejo.com/wp-content/uploads/2017/06/vallejo-metal-color-CC069-Rev01.pdf), two pages. This is an older baseline, not a verified current master.
- [x] Test the newer [CC069 Rev04 source lead](https://acrylicosvallejo.com/wp-content/uploads/2021/09/CC069-Metal_Color-rev04-baja.pdf): direct fetch returned 404. Do not use this lead as a verified source.
- [x] Extract and visually check 17 individual paints from page 44 of the downloaded [official 2026 catalog](https://acrylicosvallejo.com/wp-content/uploads/2025/10/Catalogo_2026-R02.pdf); keep its primer and varnish in a separate auxiliary list.
- [ ] Reconcile with current official product pages before release.
- [ ] Separate paints from sets, primers, varnishes, cleaners and thinners. Metal Color is its own range, not all metallic products sold by Vallejo; do not merge it with Model Color metallics or True Metallic Metal.

### 6. Two Thin Coats

- [x] Open the official Trans Atlantis Games [180-paint colour chart v6 PDF](https://transatlantisgames.com/wp-content/uploads/2024/05/a3-180-Paint-Colour-Chart-v6-1.pdf), two pages. It includes colour-wheel/triad information and paint categories.
- [x] Find the [official product guide](https://transatlantisgames.com/product-list/) as a supplementary source for product codes and categories.
- [x] Extract page 2 headings: 176 paints, two auxiliaries and two quarantined ambiguous entries; visually check names and retain printed roles separately from type.
- [ ] Resolve two different swatches both labelled Overlord Brass; enrich codes and explicit triad relationships using primary sources.
- [ ] Compare with the [official full Waves 1-3 chart listing](https://store.duncanrhodes.com/products/full-two-thin-coats-range-colour-chart) and [downloads collection](https://store.duncanrhodes.com/collections/downloads), which also lists Dark Arts. The full-chart store download requires a free checkout and email delivery; no checkout was performed.
- [ ] Check Dark Arts and any subsequent additions separately before claiming full coverage. Do not treat the older [120-colour chart](https://www.duncanrhodes.com/wp-content/uploads/2023/08/Full-120-Colour-Chart_V4-copy-1.pdf) as the current complete list.

### 7. The Army Painter / Warpaints Fanatic

- [x] Follow the manufacturer's [downloads page](https://thearmypainter.com/pages/downloads) to the [all-colours poster PDF](https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_All_Warpaints_Fanatic_Poster.pdf?v=1713535843). It opened as a one-page PDF with extractable paint names.
- [x] Extract and visually check all 216 poster cells: 210 paints plus six separately staged auxiliaries.
- [ ] Supplement missing product codes from official product pages; they remain null in staging.
- [ ] Review the official Flexible Triad and Practical Colour Naming charts linked on the same downloads page; store these as optional relationships/descriptions, not extra paints.
- [ ] Keep auxiliaries distinct and check newer releases. Fanatic must not be merged with the original Warpaints range or Speedpaint.

### 8. The Army Painter / Warpaints Air

- [x] Follow the same [official downloads page](https://thearmypainter.com/pages/downloads) to the [Warpaints Air all-colours poster PDF](https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_All_Warpaints_Air_Poster_web.pdf?v=1746018856). It opened as a one-page PDF, but the reader returned no useful name list.
- [x] Render and manually transcribe all 134 poster cells: 126 paints and eight auxiliaries, kept separate.
- [ ] Obtain product codes from official listings and reconcile current coverage.
- [ ] Check current coverage and separate primers, mediums and other auxiliaries from colours.
- [ ] Preserve Air as a distinct range even when a Fanatic paint shares its name. A suggested colour match is not the same product or formula.

## Common extraction and quality checklist

- [x] Store an eight-range source manifest with URLs, revisions where known, access date, downloaded-PDF hashes, coverage and extraction status. Extracted records carry page references and bounding boxes; visually checked JSON files are also hash-pinned.
- [ ] Confirm source-use terms before distributing a catalog; link to charts rather than bundling copyrighted PDF artwork, logos or product photos by default. Do not copy another app's database.
- [x] Prepare reviewable JSON staging outside the production seed: candidate IDs, company/range, names, available codes, types, source locations, unknown availability and review status. Finish, size, aliases and variant enrichment remain future work; no unsupported values are invented.
- [ ] Leave unsupported values null/unknown. Do not invent SKUs, discontinuation dates, exact RGB values or formula equivalence. Any sampled colour swatch must be labelled approximate and retain its source/method; metallic and transparent paints cannot be represented faithfully by a flat hex value.
- [ ] Visually check code/name alignment, wrapped names, punctuation, OCR substitutions, multilingual duplicates, and comparison tables. Reconcile unique-paint totals with the chart and current listings; show exceptions instead of hiding discrepancies.
- [ ] Distinguish single paints from sets; model set membership separately if useful. Keep triad roles, paint type and finish separate rather than forcing all of them into one enum.
- [ ] Treat conversion charts as approximate suggestions, not identity mappings or verified colour matches.
- [ ] Produce a reviewed per-range diff and explicit coverage statement before enabling it in the app.

## App integration to-do (after source review)

- [ ] Add explicit paint ranges under companies. Preserve existing company IDs and user links when normalizing labels such as `Monument Hobbies / Pro Acryl`; do not create a second company for each Vallejo range.
- [ ] Publish a small, versioned, read-only reference catalog with the app. No live scraping, external dependency on every page load, or shared editable catalog is needed for this user base.
- [ ] Give catalog paints immutable IDs independent of mutable display names. Use company/range/code plus a variant discriminator where required; use a curated stable key where no manufacturer code exists.
- [ ] Add an optional reference-catalog link to private paint records. Keep owned/wanted status, quantities, notes and custom paints account-specific. Browsing the catalog must not add every paint to everyone's inventory.
- [ ] Support recipe use without ownership, and preserve existing recipe/session history and custom paint records through catalog updates. Never auto-link ambiguous legacy names.
- [ ] Add company/range/name/code search and deliberate actions to add a reference to a recipe, owned inventory or wishlist.
- [ ] Cover schema migration, server validation, account isolation, cache upgrades, backups, duplicate prevention and catalog-update behavior with tests.

Suggested first implementation slice: validate a small sample from Model Color and Fanatic, implement stable catalog linking, then expand each of the eight ranges after review. This is a proposed order, not completed work.

## Research limits and next batch

The initial reader/network limitations were resolved with authorized direct downloads. All eight ranges have scoped chart transcriptions, with Metal Color sourced from the 2026 catalog rather than the broken Rev04 link. Monument's overlapping text was deduplicated; Citadel and Air use source-pinned visual transcription fixtures. The 2026 catalog has been used for Metal Color, but not yet compared against the Model Color chart. Downloaded PDFs are ignored research inputs, not bundled app assets.

1,277 paint rows, 23 auxiliary rows and two quarantined ambiguous entries have been generated as isolated staging JSON. No paint rows were imported into the app, no user inventory was changed, and no external account, checkout or email subscription was created. Next: resolve ambiguity, enrich codes, verify current coverage and source-use terms, then integrate a versioned reference catalog with deliberate private-inventory linking.
