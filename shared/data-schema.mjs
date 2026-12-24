import { z } from "zod";
import { catalogFields, catalogKey, linkCatalogRecords, refreshCatalogLabels } from "./catalog-links.mjs";

export const dataKinds = ["entries", "customCatalog", "paintCompanies", "paints", "paintRecipes", "paintingSessions"];
const id = z.string().min(1).max(200);
const label = z.string().min(1).max(500).refine((value) => Boolean(value.trim()), "Must not be blank");
const text = z.string().max(20000);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, "Must be a real calendar date");
const timestamp = z.string().datetime();
const base = { id, createdAt: timestamp, updatedAt: timestamp };
const quantity = z.number().int().min(0).max(1000000);
const amount = z.number().min(0).max(1000000000);
const source = z.enum(["builtin", "user"]);
export const recipeImageMaxBytes = 512 * 1024;
const recipeImage = z.object({
  dataUrl: z.string().max(Math.ceil(recipeImageMaxBytes / 3) * 4 + 23)
    .regex(/^data:image\/jpeg;base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
    .refine((value) => {
      try {
        const bytes = atob(value.slice(23));
        return bytes.length <= recipeImageMaxBytes && bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9');
      } catch { return false; }
    }, "Choose a valid JPEG image up to 512 KB."),
  alt: z.string().trim().min(1).max(500),
});
const hobbyStatus = z.enum(["unknown", "unassembled", "assembled", "primed", "wip", "painted", "prepainted", "to-strip", "commissioned"]);
const sessionFields = {
  title: label, date, durationMinutes: z.number().int().min(1).max(1440).optional(), notes: text.optional(),
  modelIds: z.array(id).min(1).max(1000).refine((ids) => new Set(ids).size === ids.length, "Duplicate model ID"),
};
const schemas = {
  entries: z.object({
    ...base, name: label, category: z.enum(["miniature", "terrain", "accessory", "board-game", "supply", "collectible"]),
    ownership: z.enum(["owned", "wishlist", "preordered", "sold"]), quantity: z.union([quantity, z.literal("?")]),
    hobbyStatus,
    unitScore: amount.optional(), manufacturer: label.optional(), gameSystem: label.optional(), faction: label.optional(), material: label.optional(),
    manufacturerId: id.optional(), gameSystemId: id.optional(), factionId: id.optional(), materialId: id.optional(),
    acquiredAt: date.optional(), paintedAt: date.optional(), msrp: amount.optional(), paid: amount.optional(),
    notes: text.optional(), storage: text.optional(), seller: text.optional(), itemType: label.optional(), loadout: text.optional(),
    boxedSet: z.string().trim().min(1).max(500).optional(),
    legacy: z.object({ workbook: label.optional(), sheet: label, row: z.number().int().positive(), status: text.optional() }).optional(),
  }),
  customCatalog: z.object({ ...base, type: z.enum(["manufacturer", "gameSystem", "faction", "material"]), value: label, parentId: id.optional(), source }),
  paintCompanies: z.object({ ...base, name: label, source }),
  paints: z.object({ ...base, companyId: id, name: label, productCode: text.optional(), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    paintType: label.optional(), stock: z.enum(["owned", "wanted", "reference"]), quantity, notes: text.optional() }),
  paintRecipes: z.object({ ...base, name: label, description: text.optional(), image: recipeImage.optional(),
    steps: z.array(z.object({ id, section: z.string().trim().max(120).optional(), area: z.string().max(500), technique: label, paintId: id.optional(), mix: text.optional(), notes: text.optional() })).max(500),
    modelIds: z.array(id).max(50000), factions: z.array(label).max(1000),
    factionIds: z.array(id).max(1000).refine((ids) => new Set(ids).size === ids.length, "Duplicate faction ID").optional() }),
  paintingSessions: z.object({ ...base, ...sessionFields, statusApplied: hobbyStatus.optional(),
    // Historical copies intentionally have no live recipe/paint/company foreign keys.
    recipeSnapshot: z.object({ recipeId: id, name: label, description: text.optional(), capturedAt: timestamp,
      steps: z.array(z.object({ id, section: z.string().trim().max(120).optional(), area: z.string().max(500), technique: label, mix: text.optional(), notes: text.optional(),
        paint: z.object({ id, name: label, companyName: label, productCode: text.optional(), colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() }).optional(),
      })).max(500).superRefine(uniqueIds),
    }).optional(),
  }),
};

function uniqueIds(records, context) {
  const ids = new Set();
  records.forEach((record, index) => {
    if (ids.has(record.id)) context.addIssue({ code: "custom", path: [index, "id"], message: "Duplicate ID" });
    ids.add(record.id);
  });
}
const arrays = Object.fromEntries(dataKinds.map((kind) => [kind, z.array(schemas[kind]).max(50000).superRefine(uniqueIds)]));
const dataSchema = z.object(arrays).superRefine((data, context) => {
  const catalog = new Map(data.customCatalog.map((record) => [record.id, record]));
  const companies = new Set(data.paintCompanies.map((record) => record.id));
  const paints = new Set(data.paints.map((record) => record.id));
  const models = new Set(data.entries.map((record) => record.id));
  function missing(path, message) { context.addIssue({ code: "custom", path, message }); }
  data.customCatalog.forEach((record, index) => {
    if (!record.parentId) return;
    const expectedType = { gameSystem: "manufacturer", faction: "gameSystem" }[record.type];
    if (!expectedType || catalog.get(record.parentId)?.type !== expectedType) missing(["customCatalog", index, "parentId"], "Parent must exist in this account and have the correct type");
  });
  data.paints.forEach((record, index) => {
    if (!companies.has(record.companyId)) missing(["paints", index, "companyId"], "Paint company is missing or still referenced by a paint");
  });
  data.entries.forEach((record, index) => {
    for (const field of catalogFields) {
      const linkedId = record[`${field}Id`];
      if (linkedId && catalog.get(linkedId)?.type !== field) missing(["entries", index, `${field}Id`], "Catalog value is missing, has the wrong type, or is still referenced by a model");
    }
    const faction = catalog.get(record.factionId);
    if (faction?.parentId && faction.parentId !== record.gameSystemId) missing(["entries", index, "factionId"], "Faction must belong to the selected system. Reassign its models before moving it.");
  });
  data.paintRecipes.forEach((record, index) => {
    (record.factionIds ?? []).forEach((factionId) => {
      if (catalog.get(factionId)?.type !== "faction") missing(["paintRecipes", index, "factionIds"], "Faction is missing or still referenced by a recipe");
    });
    uniqueIds(record.steps, { addIssue: (issue) => context.addIssue({ ...issue, path: ["paintRecipes", index, "steps", ...issue.path] }) });
    record.steps.forEach((step, stepIndex) => {
      if (step.paintId && !paints.has(step.paintId)) missing(["paintRecipes", index, "steps", stepIndex, "paintId"], "Paint is missing or still referenced by a recipe");
    });
    record.modelIds.forEach((modelId) => {
      if (!models.has(modelId)) missing(["paintRecipes", index, "modelIds"], "Model is missing or still referenced by a recipe");
    });
  });
  data.paintingSessions.forEach((record, index) => {
    record.modelIds.forEach((modelId) => {
      if (!models.has(modelId)) missing(["paintingSessions", index, "modelIds"], "Model is missing or still referenced by a painting session");
    });
  });
});

export function parseRecord(kind, value) {
  if (!Object.hasOwn(schemas, kind)) throw new Error("Unknown data type.");
  return schemas[kind].parse(value);
}
export function parseData(value) { return dataSchema.parse(value); }
export function emptyData() { return Object.fromEntries(dataKinds.map((kind) => [kind, []])); }
export function migrateCatalogData(value) { return parseData(linkCatalogRecords(parseData(value))); }

const changesSchema = z.object({
  upsert: z.object(Object.fromEntries(dataKinds.map((kind) => [kind, arrays[kind].optional()]))).strict().optional(),
  delete: z.object(Object.fromEntries(dataKinds.map((kind) => [kind, z.array(id).max(50000).optional()]))).strict().optional(),
}).strict();
export function parseChanges(value) { return changesSchema.parse(value); }
export function applyChanges(data, input) {
  const changes = parseChanges(input);
  const result = {};
  for (const kind of dataKinds) {
    const records = new Map(data[kind].map((record) => [record.id, record]));
    for (const recordId of changes.delete?.[kind] ?? []) records.delete(recordId);
    for (const record of changes.upsert?.[kind] ?? []) records.set(record.id, record);
    result[kind] = [...records.values()];
  }
  // Existing ambiguous legacy names may coexist; do not allow new collisions.
  const oldCatalog = new Map(data.customCatalog.map((item) => [item.id, item]));
  z.array(schemas.customCatalog).superRefine((items, context) => {
    for (const item of items) {
      const previous = oldCatalog.get(item.id);
      if (previous && catalogKey(previous) === catalogKey(item)) continue;
      if (result.customCatalog.some((candidate) => candidate.id !== item.id && catalogKey(candidate) === catalogKey(item))) {
        context.addIssue({ code: "custom", message: `${item.value} already exists in this catalog scope.` });
      }
    }
  }).parse(changes.upsert?.customCatalog ?? []);
  return parseData(linkCatalogRecords(result, new Set((changes.upsert?.entries ?? []).map((entry) => entry.id)), new Set((changes.upsert?.paintRecipes ?? []).map((recipe) => recipe.id))));
}

const logSessionSchema = z.object({ id, ...sessionFields, recipeId: id.optional(), hobbyStatus: hobbyStatus.optional() }).strict();
export function logPaintingSession(data, input, now = new Date().toISOString()) {
  const command = logSessionSchema.superRefine((value, context) => {
    const issue = (path, message) => context.addIssue({ code: "custom", path: [path], message });
    if (data.paintingSessions.some((session) => session.id === value.id)) issue("id", "Session already exists. Reload before logging again.");
    const modelIds = new Set(data.entries.map((entry) => entry.id));
    if (value.modelIds.some((modelId) => !modelIds.has(modelId))) issue("modelIds", "Choose models in this account.");
    if (value.recipeId && !data.paintRecipes.some((recipe) => recipe.id === value.recipeId)) issue("recipeId", "Choose a recipe in this account.");
  }).parse(input);
  const recipe = data.paintRecipes.find((record) => record.id === command.recipeId);
  const paints = new Map(data.paints.map((paint) => [paint.id, paint]));
  const companies = new Map(data.paintCompanies.map((company) => [company.id, company.name]));
  const session = {
    id: command.id, title: command.title, date: command.date, durationMinutes: command.durationMinutes,
    notes: command.notes, modelIds: command.modelIds, statusApplied: command.hobbyStatus, createdAt: now, updatedAt: now,
    recipeSnapshot: recipe ? {
      recipeId: recipe.id, name: recipe.name, description: recipe.description, capturedAt: now,
      steps: recipe.steps.map(({ paintId, ...step }) => {
        const paint = paints.get(paintId);
        return { ...step, paint: paint ? { id: paint.id, name: paint.name, companyName: companies.get(paint.companyId), productCode: paint.productCode, colorHex: paint.colorHex } : undefined };
      }),
    } : undefined,
  };
  const selected = new Set(command.modelIds);
  const entries = command.hobbyStatus ? data.entries.filter((entry) => selected.has(entry.id)).map((entry) => ({
    ...entry, hobbyStatus: command.hobbyStatus, updatedAt: now,
    ...(command.hobbyStatus === "painted" ? { paintedAt: command.date } : {}),
  })) : [];
  return applyChanges(data, { upsert: { paintingSessions: [session], entries } });
}

const backupFields = {
  format: z.literal("quartermaster-backup"), exportedAt: timestamp,
  entries: arrays.entries, customCatalog: z.array(z.unknown()).max(50000),
  paintCompanies: arrays.paintCompanies.default([]), paints: arrays.paints.default([]), paintRecipes: arrays.paintRecipes.default([]),
};
const backupSchema = z.discriminatedUnion("version", [
  z.object({ ...backupFields, version: z.literal(1), paintingSessions: z.array(z.never()).max(0).default([]) }),
  z.object({ ...backupFields, version: z.literal(2), paintCompanies: arrays.paintCompanies, paints: arrays.paints,
    paintRecipes: arrays.paintRecipes, paintingSessions: arrays.paintingSessions }),
  z.object({ ...backupFields, version: z.literal(3), paintCompanies: arrays.paintCompanies, paints: arrays.paints,
    paintRecipes: arrays.paintRecipes.superRefine((records, context) => records.forEach((record, index) => {
      if (record.factionIds === undefined) context.addIssue({ code: "custom", path: [index, "factionIds"], message: "Version 3 recipes require explicit faction IDs (or an empty array)." });
    })), paintingSessions: arrays.paintingSessions }),
]);
export function parseBackup(value) {
  const backup = backupSchema.parse(value);
  // Explicit compatibility with catalog records from the original browser-only backup.
  const catalog = backup.customCatalog.map((record) => record && typeof record === "object" ? {
    ...record, source: record.source ?? "user", createdAt: record.createdAt ?? backup.exportedAt,
    updatedAt: record.updatedAt ?? record.createdAt ?? backup.exportedAt,
  } : record);
  const data = parseData({ ...backup, customCatalog: catalog });
  return { format: backup.format, version: 3, exportedAt: backup.exportedAt,
    ...(backup.version < 3 ? migrateCatalogData(data) : parseData(refreshCatalogLabels(data))) };
}

export function validationMessage(error) {
  if (error instanceof z.ZodError) return error.issues.slice(0, 4).map((issue) => `${issue.path.join(".") || "Data"}: ${issue.message}`).join("; ");
  return error instanceof Error ? error.message : "Invalid data.";
}
