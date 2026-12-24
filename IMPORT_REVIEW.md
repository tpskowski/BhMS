# Reviewing a workbook import

Keep personal workbooks, reports and expected test results in `private-imports/` or outside the checkout. Git and the Vite development server exclude this local directory. Files there still need a separate backup. Never put personal files in `public/`, which ships with the app.

## Read-only review

Run `node scripts/review-collection-import.mjs private-imports/book.xlsx` from the project root. The script uses the app's parser and validation rules, links catalog records and checks the JSON backup round trip without writing to an account. The report includes private information such as totals and prices. Keep the output local.

Before saving, check the following.

- Compare populated rows and quantities for Collection, Terrain, Accessories and Books, Board Games, Supplies and Wishlist. Other sheets need a separate mapping. An `Import` sheet selects the canonical format.
- A missing quantity column implies one item per row. A blank, `?` or `-` in a quantity column represents an unknown quantity and contributes zero to model totals. Check the review labels on populated rows with no name.
- Repeated source rows keep separate IDs. Existing matches are consumed one-for-one. Changing a value can turn a match into a new record on reimport.
- Display stacks combine matching records while preserving their individual dates and source locations. Expand a stack before editing an individual row. Paid amounts are record totals.
- Check validation errors and skipped rows before proceeding. Verify the account backup before replacing any data.

## Optional private regression test

The [import tests](src/importer.test.ts) build synthetic workbooks in memory. To check a local workbook, place a reviewed JSON file beside it with the suffix `.expected.json`. Follow the `Expectations` type in the tests. Include the exact per-sheet counts, the fields to compare on the first rows and any expected warning. Use a separate pair of files for each workbook version.

In PowerShell, run the following from the project root.

```powershell
$env:QM_TEST_WORKBOOK = "private-imports/book.xlsx"
try { npm test -- src/importer.test.ts } finally { Remove-Item Env:QM_TEST_WORKBOOK }
```

On Linux or macOS, run `QM_TEST_WORKBOOK=private-imports/book.xlsx npm test -- src/importer.test.ts`. A missing workbook or expected-results file fails the requested test. Keep private test output out of shared logs.
