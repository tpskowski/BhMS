import { recipeImageMaxBytes } from "../shared/data-schema.mjs";

export async function prepareRecipeImage(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPG, PNG or WebP image.");
  if (file.size > 10 * 1024 * 1024) throw new Error("Choose an image smaller than 10 MB.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch { throw new Error("This image could not be opened. Try a different JPG, PNG or WebP file."); }
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 40_000_000) throw new Error("Choose an image with fewer than 40 megapixels.");
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image preparation is unavailable in this browser.");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.75, 0.6, 0.45]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const encoded = dataUrl.split(",")[1] ?? "";
      const bytes = encoded.length * 3 / 4 - (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
      if (dataUrl.startsWith("data:image/jpeg;base64,") && bytes <= recipeImageMaxBytes) return dataUrl;
    }
    throw new Error("This image is too detailed to fit. Try a smaller image.");
  } finally { bitmap.close(); }
}
