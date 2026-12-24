// @vitest-environment node
import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkedWorkbook } from "./workbookLimits";
import { parseCsvRows } from "./spreadsheet";

function book(xml: string, parts: Record<string, Uint8Array> = {}) {
  return zipSync({ "xl/workbook.xml": strToU8(xml), ...parts }, { level: 1 }).buffer as ArrayBuffer;
}

describe("spreadsheet allocation limits", () => {
  it("counts actual inflated bytes across entries, including unused attachments", () => {
    const block = new Uint8Array(1024 * 1024);
    const parts = Object.fromEntries(Array.from({ length: 49 }, (_, i) => [i + ".bin", block]));
    const archive = book("<workbook/>", parts);
    expect(archive.byteLength).toBeLessThan(1024 * 1024);
    expect(() => checkedWorkbook(archive)).toThrow(/48 MiB/);
  });

  it("rejects too many sheets even with namespace prefixes", () => {
    const xml = '<x:workbook xmlns:x="urn:test">' + "<x:sheet/>".repeat(33) + "</x:workbook>";
    expect(() => checkedWorkbook(book(xml))).toThrow(/32 worksheets/);
  });

  it("bounds both individual coordinates and total space including sparse gaps", () => {
    for (const [cell, error] of [["A50002", /rows/], ["IW1", /columns/], ["IV6000", /cells/]] as const) {
      const xml = `<worksheet><row><c r="${cell}"/></row></worksheet>`;
      expect(() => checkedWorkbook(book(xml))).toThrow(error);
    }
    const sheet = strToU8('<worksheet><row r="4000"><c r="IV4000"/></row></worksheet>');
    expect(() => checkedWorkbook(book("<workbook/>", { "a.xml": sheet, "b.xml": sheet }))).toThrow(/cells/);
  });

  it("rejects invalid archives and unsupported XML declarations", () => {
    expect(() => checkedWorkbook(new ArrayBuffer(0))).toThrow(/invalid XLSX/);
    expect(() => checkedWorkbook(book("<!DOCTYPE workbook><workbook/>"))).toThrow(/document types/);
    expect(() => checkedWorkbook(book("<workbook/>", { "../other.xml": strToU8("<a/>") }))).toThrow(/paths/);
  });

  it("enforces CSV width, length and row limits while scanning input", () => {
    expect(() => parseCsvRows(",".repeat(256))).toThrow(/columns/);
    expect(() => parseCsvRows("x".repeat(32768))).toThrow(/characters/);
    expect(() => parseCsvRows("\n".repeat(50002))).toThrow(/rows/);
  });
});
