import type { CollectionEntry, ImportSummary } from "./types";
import { fileLimit } from "./importLimits";

interface Parsed {
  entries: CollectionEntry[];
  summary: ImportSummary;
}
export type WorkerReply = { parsed: Parsed } | { error: string };

export async function parseFile(file: File, signal?: AbortSignal): Promise<Parsed> {
  signal?.throwIfAborted();
  if (file.size > fileLimit) throw new Error("Choose a file no larger than 25 MiB.");
  if (!/\.(csv|xlsx)$/i.test(file.name)) throw new Error("Choose an .xlsx or .csv file.");
  const worker = new Worker(new URL("./import.worker.ts", import.meta.url), { type: "module" });
  let abort: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<Parsed>((resolve, reject) => {
      abort = () => reject(new Error("Import cancelled."));
      timer = setTimeout(() => reject(new Error("Import timed out. Try a smaller spreadsheet.")), 30_000);
      signal?.addEventListener("abort", abort, { once: true });
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        if ("error" in data) reject(new Error(data.error));
        else resolve(data.parsed);
      };
      worker.onerror = worker.onmessageerror = () => reject(new Error("Could not read the spreadsheet."));
      worker.postMessage(file);
    });
  } finally {
    clearTimeout(timer);
    if (abort) signal?.removeEventListener("abort", abort);
    worker.terminate();
  }
}
