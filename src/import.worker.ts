import { parseCanonicalRows, parseCsvRows, parseWorkbook } from "./spreadsheet";
import type { WorkerReply } from "./importWorkerClient";

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  let reply: WorkerReply;
  try {
    const parsed = /\.csv$/i.test(file.name)
      ? parseCanonicalRows(parseCsvRows(await file.text()), file.name, "CSV")
      : await parseWorkbook(await file.arrayBuffer(), file.name);
    if (parsed.entries.length > 50_000) throw new Error("Import at most 50,000 records at once.");
    reply = { parsed };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message.slice(0, 250) : "Invalid spreadsheet." };
  }
  self.postMessage(reply);
};
