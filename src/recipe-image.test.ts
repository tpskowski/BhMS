import { afterEach, describe, expect, it, vi } from "vitest";
import { prepareRecipeImage } from "./recipe-image";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("recipe image preparation", () => {
  it("rejects unsupported and oversized files before decoding", async () => {
    const decode = vi.fn(); vi.stubGlobal("createImageBitmap", decode);
    await expect(prepareRecipeImage(new File(["<svg/>"], "active.svg", { type: "image/svg+xml" }))).rejects.toThrow("JPG, PNG or WebP");
    const large = new File([], "large.png", { type: "image/png" });
    Object.defineProperty(large, "size", { value: 11 * 1024 * 1024 });
    await expect(prepareRecipeImage(large)).rejects.toThrow("smaller than 10 MB");
    expect(decode).not.toHaveBeenCalled();
  });

  it("resizes without stretching, flattens transparency and releases the decoded image", async () => {
    const bitmap = { width: 3200, height: 2400, close: vi.fn() };
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    const drawImage = vi.fn(), fillRect = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage, fillRect } as unknown as CanvasRenderingContext2D);
    const encode = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,/9j/2Q==");
    expect(await prepareRecipeImage(new File(["png"], "tanks.png", { type: "image/png" }))).toBe("data:image/jpeg;base64,/9j/2Q==");
    expect(fillRect).toHaveBeenCalledWith(0, 0, 1600, 1200);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200);
    expect(encode).toHaveBeenCalledWith("image/jpeg", 0.86);
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it("reports corrupt images without producing a saved URL", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn().mockRejectedValue(new Error("decode failed")));
    await expect(prepareRecipeImage(new File(["invalid"], "bad.jpg", { type: "image/jpeg" }))).rejects.toThrow("could not be opened");
  });
});
