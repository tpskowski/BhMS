# Paint colour / PDF coverage

Local source inventory checked 2026-09-27. This is coverage of the PDFs already researched, not a claim that every current product is included.

## Requested ranges: all nine have PDFs

The app's **Paint charts** tab (Recipe book and Supplies) renders the reviewed `src/data/paint-colors.json` extraction as searchable HTML. It preserves the source order, names, codes, types and approximate swatches, with links to the original PDF pages and range-specific coverage notes. This is a reference browser, not an inventory import. The eight local PDF hashes were rechecked against the extraction on 2026-10-08.

| Range | Approximate hex swatches | Source |
| --- | ---: | --- |
| Monument Hobbies PRO Acryl | 144 | Manufacturer-linked Paint List, page 1 |
| Citadel / Games Workshop | 271 | 2025 gift guide, pages 22-23 |
| Vallejo Game Color | 129 | CC266, page 1 |
| Vallejo Model Color | 204 | CC329 R00, page 1 |
| Vallejo Metal Color | 17 | 2026 catalog, page 44 |
| Two Thin Coats | 176 | 180-paint v6 chart, page 2 |
| Army Painter Warpaints Fanatic | 210 | All-colours poster, page 1 |
| Army Painter Warpaints Air | 126 | All-colours poster, page 1 |
| Army Painter Speedpaint 2.0 | 90 (89 paints + medium) | Practical Naming Chart, page 1; three samples per cube |
| **Total** | **1,367** | Original sources: [source register](catalog/paints/sources.json); Speedpaint: [reference data](src/data/speedpaint-colors.json) |

The two conflicting Two Thin Coats **Overlord Brass** entries remain excluded, as do the 23 separately recorded auxiliaries. Their PDFs exist; the problem is unresolved identity or scope, not a missing PDF.

## Companies in the app with no researched PDF

These seven built-in company choices currently have no PDF in the local source register and no extracted swatch catalog:

- AK Interactive
- Ammo by Mig
- P3
- Reaper
- Scale75
- Tamiya
- Turbo Dork

This does not assert that no PDF exists online. Custom companies and user-entered paints outside the reference catalog also need a source or a manual colour. User account databases were not inspected or changed to produce this list.

## Coverage gaps within PDF-backed brands

- Citadel Air and sprays: not covered by the researched chart sections; need another source.
- Two Thin Coats Dark Arts and later additions: not covered by this older chart; need an additional source.
- PRO Acryl 1-Step, Expert Artist Acrylics, primers, basing and pigments: excluded from the current extraction (some occur in the existing brochure); not all are missing-PDF cases.
- Vallejo Xpress Color, Model Air, Liquid Metal and other ranges: outside the requested extraction; some occur in existing PDFs. Do not treat them as Model/Game/Metal Color.
- Original Warpaints and later releases: outside the supplied charts. Speedpaint 2.0 is now covered by the 90 entries in the Practical Naming Chart, not a claim of every current product.
- Current completeness of all nine ranges still needs product-list reconciliation.

## How the app uses the colours

`colorHex` already exists on a user paint and remains the optional **custom override**. When blank, paint-library and recipe swatches look up an approximate PDF colour using company plus product code, or an unambiguous exact name. Range-specific company names such as **Army Painter Air** distinguish overlapping ranges. Citadel paint type distinguishes repeated names. Unknown codes and ambiguous matches are not guessed.

The paint editor previews the matching hex and links its PDF/page. **Use PDF colour** clears a custom override only when the user saves. The old arbitrary default grey is no longer silently saved for new paints. Existing grey/custom colours are preserved because their origin cannot be inferred safely.

This is a display-reference lookup, not a bulk import into anyone's inventory, a claim of stock ownership, or a release of the full staged manufacturer catalog. No database/schema migration is needed. Backups retain custom colours; automatic colours are resolved from the application's bundled version of the reference data.

## Extraction and verification

### Speedpaint Practical Naming Chart (added 2026-10-08)

`scripts/extract-speedpaint-colors.py` reads the hash-pinned root PDF and generates a separate `src/data/speedpaint-colors.json`, preserving the original eight reviewed datasets. The 90 cube labels are primary official names; 79 adjacent practical descriptions are secondary names. Ten metallics and Speedpaint Medium have no secondary description. There are no product codes in the PDF, so none are invented.

Each entry stores `colorFaces.top`, `.left`, and `.right` plus three sample bounding boxes. Clear 3×3-point patches are rendered at 216dpi and sampled by per-channel median. All 270 patches were visually compared with their original cube crops; the review hash is in `catalog/paints/speedpaint-color-review.json`. Colours remain approximations, especially for metallics and transparent medium. The app uses three equal circular sectors with top above and left/right below, including in recipe and paint-library dots; custom `colorHex` continues to override the full dot. Secondary names are displayed and searchable in the chart and paint library. `Army Painter Speedpaint 2.0` or `Speedpaint 2.0` are recognized range-specific company names. The app links to [The Army Painter’s source PDF](https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_Speedpaint_Practical_Naming_Chart.pdf?v=1719908068). For extraction, save it as `A3_Speedpaint_Practical_Naming_Chart.pdf` at the root of your checkout.

### Original eight charts

Run `python scripts/extract-paint-colors.py` with Pillow and pypdfium2, using the eight hash-pinned PDFs in `tmp/pdfs/`. It creates `src/data/paint-colors.json` and ignored review contact sheets under `tmp/pdfs/color-review/`. The separately reviewed staging transcriptions are unchanged. Each output paint carries its source ID, one-based page and sampled bounding box; URLs and PDF hashes are retained once per source. Input hashes, coordinates, total count and uniqueness are checked before writing the final JSON.

PDFium renders at 144 dpi into RGB; the extractor takes a per-channel median from a chart-specific region away from labels/rims. PRO Acryl uses the top cap above printed letters and M/T/F markers. Rendered charts and all eight sample contact sheets were visually reviewed. The generated file's review hash is pinned in `catalog/paints/color-review.json`; re-extraction changes need another visual review, not an automatic pin update.

These are **approximate display swatches**, not manufacturer-certified RGB specifications or physical colour measurements. PDF colour profiles, rendering engines and screens can change RGB output. Metallic reflections, translucency, fluorescent effects, texture, undercoats and paint mixes cannot be represented faithfully by one hex value. Source PDFs/artwork are not bundled or redistributed with the app.

Verification: 130 tests pass, production build succeeds, and the original eight staging batches still pass catalog validation. Browser inspection used an isolated sample of all eight ranges plus an unmatched Reaper paint; checked displayed hex values, the PDF/page link, a custom override, and returning to automatic colour without submitting or changing an account record.
