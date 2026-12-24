// @vitest-environment node
import { isFileLoadingAllowed, resolveConfig } from "vite";
import { expect, it } from "vitest";

it("keeps local data out of the Vite development server while allowing shared assets", async () => {
  const config = await resolveConfig({ envDir: false }, "serve");
  const allowed = (name) => isFileLoadingAllowed(config, `${config.root}/${name}`);
  for (const name of [
    "import.xlsx", "inventory.XLS", "purchases.csv", "import.xlsx.expected.json",
    "private-imports/audit.md",
    "private-imports/books/sample.xlsx.expected.json", "tmp/pdfs/preview.png",
    "server.log", "data/dump.json", "dev-data/quartermaster.sqlite-wal",
    "quartermaster-backup-2000-01-01.json", "bhms-backup-2000-01-01.json", "mockups/index.html", "docs/ideas/test/index.html", "input.pdf", "backups/manual.json", ".env.local",
  ]) {
    expect(allowed(name), name).toBe(false);
  }
  for (const name of [
    "src/data/paint-colors.json", "public/favicon.svg", "src/importTemplate.ts",
  ]) {
    expect(allowed(name), name).toBe(true);
  }
});
