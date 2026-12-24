# Paint reference research data

The `staging/` transcription batches are **not imported as user inventory or a released catalog**. The application now uses a separate, derived [approximate colour lookup](../../src/data/paint-colors.json) for display only, generated from these identities and the pinned PDFs. See [PDF coverage and missing sources](../../PAINT_PDF_COVERAGE.md). Existing user colours take priority; account data is not changed by the lookup.

## Chart transcription - 2026-09-26

| Range | Paint records | Separately recorded auxiliaries | Source |
| --- | ---: | ---: | --- |
| Vallejo Model Color | 204 | 0 | [CC329 R00 PDF](https://acrylicosvallejo.com/wp-content/uploads/2024/03/CC329-R00-Model-Color-NewIC.pdf), page 1, main colour panels |
| Vallejo Game Color | 129 | 0 | [CC266 PDF](https://acrylicosvallejo.com/wp-content/uploads/2025/09/CC266-Game_Color.pdf), page 1, Game Color panels only |
| Vallejo Metal Color | 17 | 2 | [2026 catalog](https://acrylicosvallejo.com/wp-content/uploads/2025/10/Catalogo_2026-R02.pdf), page 44 |
| Army Painter Warpaints Fanatic | 210 | 6 | [Official all-colours PDF](https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_All_Warpaints_Fanatic_Poster.pdf?v=1713535843), page 1 |
| Monument Hobbies PRO Acryl | 144 | 1 | [Manufacturer-linked Paint List](https://monumenthobbies.com/pages/color-brochure), page 1; selected miniature-paint sections |
| Citadel Colour | 271 | 4 | [2025 gift guide](https://assets.warhammer-community.com/warhammer_christmas_gift_guide_2025-ab0gbw34xo-t3umfix5so.pdf), PDF pages 22-23 |
| Two Thin Coats | 176 | 2 | [180-paint v6 chart](https://transatlantisgames.com/wp-content/uploads/2024/05/a3-180-Paint-Colour-Chart-v6-1.pdf), page 2; two additional ambiguous entries quarantined |
| Army Painter Warpaints Air | 126 | 8 | [Official poster](https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_All_Warpaints_Air_Poster_web.pdf?v=1746018856), page 1 |
| Total | 1,277 | 23 | Plus two quarantined entries; not a claim of current commercial completeness |

PDF visual review checked the extracted English names and available codes against the chart panels. Model Color abbreviations are retained as printed. Fanatic has no codes on its poster, so its `productCode` remains null. There are no guessed hex values, stock states, quantities or availability claims. Model Color auxiliaries were outside the extraction region and are not counted above.

Game Color has a source numbering error: Goblin Green `72.030` and Sick Green `72.029` both have printed position 51, and 80 is absent. Both paints are retained, with separate product codes and bounding boxes. The chart's printed footer says CC266 R02 although the PDF metadata title says Rev03. These differences are recorded, not silently corrected.

`review.json` pins the exact JSON files that were visually checked. `reviewStatus: extracted` describes their processing stage; it is not release approval. Current product listings, missing codes, source-use terms and production ID/migration policy still need review. IDs in staging are candidates; once published they must become immutable even when names change.

Air's labels are not extractable text; Citadel's text layers overlap. Both use explicit, source-pinned manual transcription fixtures checked against rendered panels. Citadel types are part of candidate IDs so Dry and Layer paints sharing a name remain separate. This source covers Base, Layer, Shade, Contrast, Dry and Technical, **not Air or sprays**.

Monument text is deduplicated and section headings excluded. Core, Signature, AMP, transparent, fluorescent and wash sections are included; Expert Artist Acrylics, 1-Step, primers, basing and pigments are excluded. Three metallic markers outside the metallic section are recorded; other Signature/AMP types remain `Unspecified` where not established by this extraction.

Two Thin Coats uses the comparison table's own headings, never the equivalent other-brand products. The visible Ares Flesh heading overrides hidden overlapping Bard Skin text. Two different swatches print **Overlord Brass** (rows 27/1 and 28/6); both remain in `unresolvedEntries`, excluded from the paint count, until their identities are verified. Shadow/Midtone/Highlight and Brights roles are separate from paint type; triad relationships are not yet modeled. Codes absent from the charts stay null.

## Files

- `sources.json`: eight-range source register, exact URLs, downloaded-PDF SHA-256 hashes and coverage limitations.
- `staging/*.json`: generated records, each carrying a source ID, one-based PDF page, chart locator and bounding box in PDF points measured from the top-left.
- `review.json`: checked output digests/counts and unresolved release work.
- `transcriptions/*.json`: manually read Citadel and Air labels, tied to exact PDF hashes; reproducible inputs, not scraped product data.
- `validate.mjs` and `catalog.test.mjs`: structural, provenance, count, collision, omission and review-integrity checks.
- [`scripts/extract-paint-charts.py`](../../scripts/extract-paint-charts.py): hash-pinned, layout-specific extraction script.

## Reproduce

1. Download the eight source PDFs from `sources.json` into the ignored `tmp/pdfs/` directory with these exact names:

   - `model-color.pdf`: `vallejo-model-color-cc329-r00`
   - `fanatic.pdf`: `army-painter-fanatic-poster`
   - `game-color.pdf`: `vallejo-game-color-cc266-2025`
   - `vallejo-2026.pdf`: `vallejo-metal-color-catalog-2026`
   - `pro-acryl.pdf`: `monument-pro-acryl-list`
   - `citadel.pdf`: `gw-citadel-gift-guide-2025`
   - `two-thin-coats.pdf`: `two-thin-coats-180-v6`
   - `air.pdf`: `army-painter-air-poster`
2. Use Python with `pdfplumber` installed and run from the repository root:

```sh
python scripts/extract-paint-charts.py
npm run catalog:validate
npm test
```

No additional npm/runtime dependency was added. Python/pdfplumber is development-only. The extractor has no network or database access, rejects changed source hashes, checks document dimensions and expected coverage, and writes only the eight staging JSON files after extraction validation. Generated JSON uses LF line endings for identical Windows/Linux hashes; the first four batches were normalized without changing their records. It relies on the pinned layouts; changed charts need explicit review, not a blind hash update. Do not run Python with `-O`.

If the local npm launcher is unavailable, equivalent checks are:

```sh
node catalog/paints/validate.mjs
node node_modules/vitest/vitest.mjs run
```

Downloaded PDFs and inspection renders are retained locally under ignored `tmp/pdfs/` for the continuing research pass. They are not copied to `public/`, shipped with the app or added to user accounts. The JSON and manifests remain reviewable without the PDF tools.

## Remaining review

All eight requested ranges now have chart transcriptions. Resolve the Two Thin Coats duplicate labels, enrich missing manufacturer codes, compare current listings and later releases, review source-use terms, and finalize immutable production IDs. The Two Thin Coats official product-guide page was retrieved for later code enrichment; it has not been extracted. No chart transcription alone establishes current completeness.

See [the full checklist](../../PAINT_CATALOG_TODO.md) for source links, scope decisions and app integration work. Full inventory/catalog import still requires the outstanding gates. Approximate display swatches are reviewed separately in `color-review.json` and never create owned paints.
