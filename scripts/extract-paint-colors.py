"""Sample approximate sRGB display colours from hash-pinned PDF charts.

Development only: pdfplumber, pypdfium2 and Pillow. Never writes account data
or changes the separately reviewed name transcriptions. Run from any directory.
"""
import hashlib
import json
import re
from pathlib import Path
from statistics import median

import pypdfium2 as pdfium
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    "vallejo-model-color-cc329-r00": "model-color.pdf",
    "vallejo-game-color-cc266-2025": "game-color.pdf",
    "vallejo-metal-color-catalog-2026": "vallejo-2026.pdf",
    "army-painter-fanatic-poster": "fanatic.pdf",
    "army-painter-air-poster": "air.pdf",
    "monument-pro-acryl-list": "pro-acryl.pdf",
    "gw-citadel-gift-guide-2025": "citadel.pdf",
    "two-thin-coats-180-v6": "two-thin-coats.pdf",
}


def sample_box(paint):
    """Chart-specific clear interiors, in top-left PDF points; avoid labels/rims."""
    x, y, right, bottom = paint["source"]["bbox"]
    source = paint["source"]["id"]
    if source.startswith("vallejo-model") or source.startswith("vallejo-game"):
        return (x + 8, y - 18, x + 27, y - 8)
    if source.startswith("vallejo-metal"):
        return (x - 66, y + 12, x - 24, y + 39)
    if source.startswith("army-painter-fanatic"):
        row, col = [int(n) - 1 for n in re.findall(r":(\d+)", paint["source"]["locator"])]
        cx = 46.09 + (row % 2) * 31.394 + col * 62.7873
        cy = 124 + row * 52.0232
        return (cx - 12, cy + 15, cx + 12, cy + 21)
    if source.startswith("army-painter-air"):
        cx, cy = (x + right) / 2, (y + bottom) / 2
        return (cx - 12, cy + 17, cx + 12, cy + 23)
    if source.startswith("gw-citadel"):
        return (x + 8, y + 22, x + 51, y + 26)
    if source.startswith("monument"):
        # Top cap of each 105pt disk, above names and large M/T/F overlays.
        cx = (x + right) / 2
        return (cx - 10, bottom - 94, cx + 10, bottom - 90)
    if source.startswith("two-thin"):
        return (x - 27, y + 10, x - 10, y + 22)
    raise ValueError(source)


def main():
    manifest = json.loads((ROOT / "catalog/paints/sources.json").read_text(encoding="utf-8"))
    result = {"schemaVersion": 1, "method": "PDFium RGB render at 144 dpi; per-channel median of chart interior away from labels and markers; approximate, not measured paint colour", "sources": {}, "paints": []}
    previews = ROOT / "tmp/pdfs/color-review"
    previews.mkdir(parents=True, exist_ok=True)
    for source in manifest["sources"]:
        sid = source["id"]
        path = ROOT / "tmp/pdfs" / FILES[sid]
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest != source["sha256"]:
            raise ValueError(f"PDF changed: {sid}; review its layout before updating pins")
        batch = json.loads((ROOT / f"catalog/paints/staging/{sid}.json").read_text(encoding="utf-8"))
        if batch["sourceSha256"] != digest:
            raise ValueError(f"Transcription source mismatch: {sid}")
        result["sources"][sid] = {"url": source["documentUrl"], "sha256": digest, "rangeId": source["rangeId"]}
        pdf = pdfium.PdfDocument(str(path))
        pages = {}
        sheet = Image.new("RGB", (1000, ((len(batch["paints"]) + 4) // 5) * 64), "white")
        draw = ImageDraw.Draw(sheet)
        for index, paint in enumerate(batch["paints"]):
            page_no = paint["source"]["page"]
            if page_no not in pages:
                page = pdf[page_no - 1]
                pages[page_no] = page.render(scale=2).to_pil().convert("RGB")
            page_image = pages[page_no]
            box = tuple(round(v, 2) for v in sample_box(paint))
            pixel_box = tuple(round(v * 2) for v in box)
            if not (0 <= pixel_box[0] < pixel_box[2] <= page_image.width and 0 <= pixel_box[1] < pixel_box[3] <= page_image.height):
                raise ValueError(f"Invalid sample: {paint['id']} {box}")
            crop = page_image.crop(pixel_box)
            rgb = tuple(round(median(crop.getchannel(channel).getdata())) for channel in range(3))
            color = "#" + "".join(f"{v:02x}" for v in rgb)
            result["paints"].append({key: paint[key] for key in ("id", "companyId", "rangeId", "name", "productCode", "subtype")} | {
                "colorHex": color, "approximate": True,
                "sourceId": sid, "page": page_no, "sampleBbox": list(box),
            })
            # Review contact sheets pair the actual sampled patch with its hex.
            sx, sy = index % 5 * 200, index // 5 * 64
            draw.rectangle((sx, sy, sx + 38, sy + 38), fill=color, outline="#777777")
            sheet.paste(crop.resize((38, 38)), (sx + 42, sy))
            draw.text((sx + 84, sy), color, fill="black")
            draw.text((sx, sy + 41), paint["name"][:29], fill="black")
            draw.text((sx + 84, sy + 15), paint["productCode"] or paint["subtype"], fill="black")
        sheet.save(previews / f"{sid}.png")
        print(f"{sid}: {len(batch['paints'])} approximate swatches")
        pdf.close()
    if len(result["paints"]) != 1277 or len({p["id"] for p in result["paints"]}) != 1277:
        raise ValueError("Unexpected paint coverage")
    out = ROOT / "src/data/paint-colors.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
