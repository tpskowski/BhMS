import { strToU8, zipSync } from "fflate";

export const importHeaders = [
  "Name", "Category", "Ownership", "Quantity", "Unit Strength", "Manufacturer",
  "Game System", "Faction", "Material", "Item Type", "Loadout", "Hobby Status",
  "Acquired", "Painted", "MSRP", "Paid", "Notes", "Storage", "Seller",
];

const schema = "http://schemas.openxmlformats.org";
const spreadsheet = `${schema}/spreadsheetml/2006/main`;
const relationships = `${schema}/officeDocument/2006/relationships`;
const packageSchema = `${schema}/package/2006`;
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

// Minimal Open XML for a blank template and small in-memory parser tests.
// Text is always literal, including values starting with an equals sign.
export function workbook(sheets: Record<string, (string | number)[][]>): ArrayBuffer {
  const files: Record<string, Uint8Array> = {};
  const sheetTags: string[] = [], links: string[] = [], types: string[] = [];
  for (const [index, [name, rows]] of Object.entries(sheets).entries()) {
    const id = index + 1;
    const path = `worksheets/sheet${id}.xml`;
    sheetTags.push(`<sheet name="${xml(name)}" sheetId="${id}" r:id="rId${id}"/>`);
    links.push(`<Relationship Id="rId${id}" Type="${relationships}/worksheet" Target="${path}"/>`);
    types.push(`<Override PartName="/xl/${path}" ContentType="${mime}.worksheet+xml"/>`);
    const data = rows.map((row, i) => {
      if (row.length > 26) throw new RangeError("Templates support columns A through Z.");
      const cells = row.map((value, j) => {
        const ref = String.fromCharCode(65 + j) + (i + 1);
        return typeof value === "number"
          ? `<c r="${ref}"><v>${value}</v></c>`
          : `<c r="${ref}" t="inlineStr"><is><t>${xml(value)}</t></is></c>`;
      });
      return `<row r="${i + 1}">${cells.join("")}</row>`;
    });
    files[`xl/${path}`] = strToU8(`<worksheet xmlns="${spreadsheet}"><sheetData>${data.join("")}</sheetData></worksheet>`);
  }
  files["[Content_Types].xml"] = strToU8(`<Types xmlns="${packageSchema}/content-types">
    <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
    <Default Extension="xml" ContentType="application/xml"/>
    <Override PartName="/xl/workbook.xml" ContentType="${mime}.sheet.main+xml"/>${types.join("")}</Types>`);
  files["_rels/.rels"] = strToU8(`<Relationships xmlns="${packageSchema}/relationships">
    <Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  files["xl/workbook.xml"] = strToU8(`<workbook xmlns="${spreadsheet}" xmlns:r="${relationships}"><sheets>${sheetTags.join("")}</sheets></workbook>`);
  files["xl/_rels/workbook.xml.rels"] = strToU8(`<Relationships xmlns="${packageSchema}/relationships">${links.join("")}</Relationships>`);
  return zipSync(files).buffer as ArrayBuffer;
}

export function importTemplate(format: "xlsx" | "csv") {
  return format === "csv"
    ? new Blob([importHeaders.join(",") + "\r\n"], { type: "text/csv;charset=utf-8" })
    : new Blob([workbook({ Import: [importHeaders] })], { type: `${mime}.sheet` });
}
