import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseFile } from "./importWorkerClient";

const terminate = vi.fn();
const postMessage = vi.fn();
const file = new File(["Name\nTrooper"], "test.csv");

class WorkerStub {
  terminate = terminate;
  postMessage = postMessage;
  onmessage?: (message: { data: unknown }) => void;
  constructor() { current = this; }
}
let current: WorkerStub;

describe("spreadsheet worker lifetime", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.stubGlobal("Worker", WorkerStub);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it("refuses oversized files before handing them to a worker", async () => {
    await expect(parseFile({ name: "test.xlsx", size: 25 * 1024 * 1024 + 1 } as File)).rejects.toThrow(/25 MiB/);
    expect(postMessage).not.toHaveBeenCalled();
  });
  it("terminates immediately on cancellation", async () => {
    const controller = new AbortController();
    const result = parseFile(file, controller.signal);
    controller.abort();
    await expect(result).rejects.toThrow(/cancelled/);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("terminates a stalled parser", async () => {
    const result = parseFile(file);
    vi.advanceTimersByTime(30_000);
    await expect(result).rejects.toThrow(/timed out/);
    expect(terminate).toHaveBeenCalledTimes(1);
  });
  it("cleans up on a successful preview or a rejected file", async () => {
    const result = parseFile(file);
    current.onmessage?.({ data: { parsed: { entries: [] } } });
    await expect(result).resolves.toEqual({ entries: [] });
    const rejected = parseFile(file);
    current.onmessage?.({ data: { error: "Too many rows" } });
    await expect(rejected).rejects.toThrow(/Too many rows/);
    expect(terminate).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });
});
