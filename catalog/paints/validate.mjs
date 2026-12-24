import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { z } from "zod";

const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const paint = z.object({
  id: z.string().regex(/^paint:[a-z0-9-]+:[a-z0-9-]+:[a-z0-9.-]+$/),
  companyId: identifier,
  rangeId: identifier,
  name: z.string().min(1).max(150).refine((name) => name === name.trim() && !/[\u0000-\u001f\ufffd]/u.test(name)),
  productCode: z.string().min(1).nullable(),
  kind: z.enum(["paint", "auxiliary"]),
  subtype: z.enum(["Acrylic", "Ink", "Metallic", "Wash", "Effect", "Fluorescent", "Auxiliary", "Transparent", "Unspecified", "Glaze", "Base", "Layer", "Shade", "Dry", "Contrast", "Technical"]),
  sourceSection: z.string().min(1).optional(),
  sourceRole: z.enum(["Shadow", "Midtone", "Highlight", "Brights"]).optional(),
  reviewIssues: z.array(z.string().min(1)).min(1).optional(),
  colorHex: z.null(),
  availability: z.literal("unknown"),
  reviewStatus: z.enum(["extracted", "needs-review"]),
  source: z.object({
    id: identifier,
    page: z.number().int().positive(),
    locator: z.string().min(1),
    bbox: z.tuple([z.number().nonnegative(), z.number().nonnegative(), z.number().positive(), z.number().positive()])
      .refine(([x0, y0, x1, y1]) => x0 < x1 && y0 < y1),
  }).strict(),
}).strict();

const batch = z.object({
  schemaVersion: z.literal(1),
  status: z.literal("staging-only"),
  sourceId: identifier,
  sourceSha256: hash,
  paints: z.array(paint).min(1),
  excludedAuxiliaries: z.array(paint),
  unresolvedEntries: z.array(paint).optional(),
}).strict();

export function validateBatch(data, sources) {
  const parsed = batch.parse(data);
  const source = sources.find((entry) => entry.id === parsed.sourceId);
  assert(source, `Unknown source ${parsed.sourceId}`);
  assert.equal(source.sha256, parsed.sourceSha256, "Source digest mismatch");
  const ids = new Set(), codes = new Set(), locators = new Set();
  for (const [records, expectedKind, expectedReview] of [[parsed.paints, "paint", "extracted"], [parsed.excludedAuxiliaries, "auxiliary", "extracted"], [parsed.unresolvedEntries ?? [], "paint", "needs-review"]]) {
    for (const row of records) {
      assert.equal(row.kind, expectedKind, "Auxiliaries must not enter paint inventory candidates");
      assert.equal(row.subtype === "Auxiliary", expectedKind === "auxiliary", "Auxiliary classification mismatch");
      assert.equal(row.reviewStatus, expectedReview, "Unresolved entries must remain quarantined");
      if (expectedReview === "needs-review") assert(row.reviewIssues?.length, "Unresolved entry needs an explanation");
      assert.equal(row.rangeId, source.rangeId, "Source range mismatch");
      assert.equal(row.source.id, source.id, "Record source mismatch");
      assert(row.id.startsWith(`paint:${row.companyId}:${row.rangeId}:`), "ID namespace mismatch");
      assert(!ids.has(row.id), `Duplicate ID ${row.id}`);
      ids.add(row.id);
      const locator = `${row.source.page}:${row.source.locator}`;
      assert(!locators.has(locator), `Duplicate source locator ${locator}`);
      locators.add(locator);
      if (row.productCode !== null) {
        const key = `${row.companyId}:${row.rangeId}:${row.productCode}`;
        assert(!codes.has(key), `Duplicate product code ${key}`);
        codes.add(key);
      }
    }
  }
  return parsed;
}

export function validateCatalog(directory = new URL("./", import.meta.url)) {
  const manifest = JSON.parse(readFileSync(new URL("sources.json", directory), "utf8"));
  const review = JSON.parse(readFileSync(new URL("review.json", directory), "utf8"));
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(review.schemaVersion, 1);
  assert.equal(review.releaseApproved, false, "This validator is only for unreleased staging data");
  assert.equal(new Set(manifest.sources.map((s) => s.id)).size, manifest.sources.length);
  assert.equal(new Set(review.files.map((s) => s.sourceId)).size, review.files.length);
  for (const source of manifest.sources) {
    identifier.parse(source.id);
    identifier.parse(source.rangeId);
    if (source.sha256 !== null) hash.parse(source.sha256);
    assert(source.documentUrl || source.landingUrl, `Missing source URL: ${source.id}`);
    for (const url of [source.documentUrl, source.landingUrl].filter(Boolean)) {
      assert.equal(new URL(url).protocol, "https:", "Source URLs must be HTTPS");
    }
  }
  for (const entry of review.files) hash.parse(entry.sha256);
  const files = readdirSync(new URL("staging/", directory)).filter((name) => name.endsWith(".json")).sort();
  assert.deepEqual(files, review.files.map((entry) => `${entry.sourceId}.json`).sort(), "Unreviewed or missing staging files");
  const ids = new Set();
  const totals = { ranges: files.length, paints: 0, auxiliaries: 0, unresolved: 0 };
  for (const name of files) {
    const bytes = readFileSync(new URL(`staging/${name}`, directory));
    const data = validateBatch(JSON.parse(bytes.toString("utf8")), manifest.sources);
    const entry = review.files.find((item) => item.sourceId === data.sourceId);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), entry.sha256, `Changed reviewed data: ${name}`);
    assert.equal(data.paints.length, entry.paints);
    assert.equal(data.excludedAuxiliaries.length, entry.auxiliaries);
    assert.equal(data.unresolvedEntries?.length ?? 0, entry.unresolved ?? 0);
    for (const row of [...data.paints, ...data.excludedAuxiliaries, ...(data.unresolvedEntries ?? [])]) {
      assert(!ids.has(row.id), `Duplicate cross-file ID ${row.id}`);
      ids.add(row.id);
    }
    totals.paints += data.paints.length;
    totals.auxiliaries += data.excludedAuxiliaries.length;
    totals.unresolved += data.unresolvedEntries?.length ?? 0;
  }
  return totals;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fileURLToPath(pathToFileURL(process.argv[1]))) {
  const result = validateCatalog();
  console.log(`Validated ${result.paints} staging paints in ${result.ranges} ranges; ${result.auxiliaries} separate auxiliaries; ${result.unresolved} quarantined entries. Not approved for release.`);
}
