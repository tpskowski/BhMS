import { Unzip, UnzipInflate, zipSync } from "fflate";
import { SaxesParser } from "saxes";
import { fileLimit, rowLimit, columnLimit, cellLimit } from "./importLimits";

const expandedLimit = 48 * 1024 * 1024;
const sheetLimit = 32;

function checkRow(value: string) {
  if (!/^[1-9]\d{0,4}$/.test(value) || Number(value) > rowLimit) {
    throw new Error("A worksheet exceeds 50,001 rows or has an invalid row reference.");
  }
  return Number(value);
}

// Check the XML before the spreadsheet reader pads sparse rows and columns.
// Count actual cells as well as the rectangular arrays it could allocate.
class WorkbookBudget {
  private sheets = 0;
  private worksheets = 0;
  private cells = 0;
  private paddedCells = 0;
  private rows = 0;
  private elements = 0;

  inspect(bytes: Uint8Array) {
    let height = 0;
    let width = 0;
    let column = 0;
    let depth = 0;
    const xml = new SaxesParser();
    xml.on("doctype", () => { throw new Error("Workbook document types are unsupported."); });
    xml.on("closetag", () => { depth--; });
    xml.on("opentag", ({ name, attributes }) => {
      if (++depth > 128 || ++this.elements > 3_500_000) throw new Error("Workbook XML is too complex.");
      const tag = name.slice(name.lastIndexOf(":") + 1);
      if ((tag === "sheet" && ++this.sheets > sheetLimit)
        || (tag === "worksheet" && ++this.worksheets > sheetLimit)) {
        throw new Error("Use a workbook with at most 32 worksheets.");
      }
      if (tag === "row") {
        if (++this.rows > 100_000) throw new Error("Workbook exceeds 100,000 total rows.");
        height = Math.max(height + 1, attributes.r === undefined ? 0 : checkRow(attributes.r));
        column = 0;
      } else if (tag === "c") {
        if (++this.cells > cellLimit) throw new Error("Workbook exceeds 1,500,000 cells.");
        if (attributes.r !== undefined) {
          const ref = /^([A-Z]{1,3})([0-9]+)$/.exec(attributes.r);
          if (!ref) throw new Error("Invalid workbook cell reference.");
          height = Math.max(height, checkRow(ref[2]));
          column = 0;
          for (const letter of ref[1]) column = column * 26 + letter.charCodeAt(0) - 64;
        } else {
          column++;
        }
        width = Math.max(width, column);
      }
      if (height > rowLimit || width > columnLimit) throw new Error("Use at most 50,001 rows and 256 columns per worksheet.");
      if (this.paddedCells + height * width > cellLimit) throw new Error("Workbook exceeds 1,500,000 cells including gaps.");
    });
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for (let i = 0; i < bytes.length; i += 65536) {
      xml.write(decoder.decode(bytes.subarray(i, i + 65536), { stream: true }));
    }
    xml.write(decoder.decode()).close();
    this.paddedCells += height * width;
  }
}

export function checkedWorkbook(input: ArrayBuffer): ArrayBuffer {
  if (input.byteLength > fileLimit) throw new Error("Choose a file no larger than 25 MiB.");
  const files: Record<string, Uint8Array> = Object.create(null);
  const names = new Set<string>();
  const budget = new WorkbookBudget();
  let expanded = 0;
  let pending = 0;
  const archive = new Unzip((file) => {
    const name = file.name;
    if (names.size >= 512 || names.has(name) || name.length > 512 || name.includes("\\")
      || name.startsWith("/") || name.split("/").includes("..")) {
      throw new Error("Too many ZIP entries or invalid workbook paths.");
    }
    names.add(name);
    const keep = name.endsWith(".xml") || name.endsWith(".xml.rels");
    const chunks: Uint8Array[] = [];
    let size = 0;
    pending++;
    file.ondata = (error, chunk, final) => {
      if (error) throw error;
      // Count the bytes actually emitted, including ignored attachments.
      expanded += chunk.length;
      if (expanded > expandedLimit) throw new Error("Expanded workbook exceeds 48 MiB.");
      if (keep && chunk.length) {
        chunks.push(chunk);
        size += chunk.length;
      }
      if (!final) return;
      pending--;
      if (!keep) return;
      const bytes = new Uint8Array(size);
      let pos = 0;
      for (const part of chunks) {
        bytes.set(part, pos);
        pos += part.length;
      }
      budget.inspect(bytes);
      files[name] = bytes;
    };
    file.start();
  });
  archive.register(UnzipInflate);
  const bytes = new Uint8Array(input);
  // Small compressed chunks bound overshoot before the next budget check.
  for (let i = 0; i < bytes.length; i += 4096) {
    archive.push(bytes.subarray(i, i + 4096), i + 4096 >= bytes.length);
  }
  if (pending || !files["xl/workbook.xml"]) throw new Error("Incomplete or invalid XLSX workbook.");
  // Give the reader only checked XML, with fresh sizes and no compression.
  // It must never unpack the original archive a second time.
  return zipSync(files, { level: 0 }).buffer as ArrayBuffer;
}
