# Dice & Paint theme verification

Verified 2026-09-27. This is a styling update; existing layout structure, copy, routes, recipe/collection workflows, and account data are preserved. The only new interface control is the theme selector.

## Implementation

- `src/theme.css`: exact requested light/dark semantic palettes, shared derived interaction tokens, subtle page gradient, and local font-face declarations.
- `src/styles.css`: shared tokens applied across navigation, tables, forms, recipe readers/editors, dialogs, notices, hover states, and focus indicators. Secondary orange/violet details are decorative; readable labels accompany status dots. Actual paint swatch colors are preserved.
- `public/theme-init.js`: synchronous, same-origin startup before CSS and body rendering. Explicit preferences set root `data-theme`; the device default leaves that attribute absent. CSS sets the active `color-scheme`. The browser theme color and favicon follow the selection.
- `src/components/ThemeControl.tsx`: device/light/dark selection in the sidebar, Data & backup page, and signed-out screen. Local key: `quartermaster:theme`. Choosing the device setting removes the saved override. Cross-tab storage events synchronize controls.
- `public/fonts`: normal-style Latin and Latin Extended WOFF2 subsets, with `font-display: swap`. Noto Sans supports variable weights 100–900; Noto Serif Display headings use 900. Latin faces are preloaded; all font files are available to the PWA cache. No third-party runtime font requests. Original licenses and source URLs are included.

## Automated checks

- `npm test`: 121 tests pass across 15 files, including nine new theme regressions.
- `npm run build`: TypeScript and production/PWA build pass.
- Theme tests cover exact color values, matching automatic/explicit dark palettes, restored overrides, OS changes, blocked storage, invalid preferences, cross-tab synchronization, startup script ordering, local WOFF2 signatures and font declarations, and token-only component colors.
- Tested text, supporting-text, note, link, and button color pairings meet 4.5:1 contrast on the defined UI surfaces. Accent focus rings meet 3:1 against those surfaces. These tests are not a full accessibility audit.

## Browser checks

Checked both themes in the in-app browser at desktop size (1280 × 720) and mobile size (390 × 844):

- Production build on port 3003: signed-out screen, native theme selector, reload persistence, password field keyboard focus, correct favicon and CSS color-scheme, and no horizontal overflow. Restored the original device-setting preference afterward. No credentials were submitted.
- Isolated local sample using the real recipe book, recipe drawer, and theme components: recipe index/reader, Method/Paints views, editor tabs and fields, desktop/mobile layout, light/dark dialog surfaces, and keyboard focus. This used sample data, not a signed-in user's collection.
- All four local font subsets reported loaded after testing Latin and Latin Extended text. Heading computed styles showed Noto Serif Display, weight 900, and 1.1 line-height; the body uses Noto Sans with a 1.7 base line-height.
- Light/red and dark/lime focus outlines remained visible. Native select controls and options used the active theme; hover styles use the shared accent-hover and surface tokens.

The temporary screenshots and sample harness were removed after verification. Repeat the visual checks in both themes at desktop and mobile widths.

## Limits

- Browser checks were in the in-app browser, not an exhaustive Safari/Firefox/device matrix. Authenticated account workflows were not retested against real user data; their existing regression suite passes.
- Only normal Latin/Latin Extended fonts are bundled. Other writing systems use system fallbacks; a separate italic face is not bundled.
- The requested `--line` colors deliberately produce subtle borders and do not universally meet 3:1 non-text contrast. Text and focus contrast checks should not be read as a claim of complete WCAG conformance.
- OS-managed installed-PWA launch surfaces and manifest metadata remain statically light; the running page, native controls, browser theme color, and favicon switch dynamically. Existing cached installations may need a reload to receive the updated application bundle.
- Browser storage restrictions prevent persistence across reloads, while the in-document selector still works. Preference is per browser origin, not synchronized through accounts.
