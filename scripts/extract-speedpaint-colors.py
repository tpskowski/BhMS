"""Extract the Speedpaint chart without changing earlier reviewed catalogs.

Run from any directory with pdfplumber, pypdfium2 and Pillow installed.
Positions are PDF points from the top left. Name crops separate cube lettering
from practical descriptions; three clear interior samples avoid text and edges.
"""
import hashlib
import json
import re
from pathlib import Path
from statistics import median

import pdfplumber
import pypdfium2 as pdfium
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "A3_Speedpaint_Practical_Naming_Chart.pdf"
SHA256 = "328814842ba65f4049db3fc4d2ef72db4d2fd614ab47dbc42e16290a6c0b4f8f"


def main():
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SHA256:
        raise ValueError("Source PDF changed; review layout before changing its hash pin")
    pdf = pdfium.PdfDocument(str(SOURCE))
    assert len(pdf) == 1
    render = pdf[0].render(scale=3).to_pil().convert("RGB")
    review = Image.new("RGB", (1500, 18 * 84), "white")
    draw = ImageDraw.Draw(review)
    paints = []
    with pdfplumber.open(SOURCE) as document:
        page = document.pages[0]
        assert abs(page.width - 841.89) < .1 and abs(page.height - 1190.55) < .1
        for column in range(5):
            for row in range(18):
                x, y = 36 + column * 153.978, 203 + row * 49.6515
                name = " ".join((page.crop((x-1, y-1, x+38, y+41)).extract_text(x_tolerance=1, y_tolerance=2) or "").split())
                secondary = " ".join((page.crop((x+40, y-1, min(x+150, 841), y+41)).extract_text(x_tolerance=1, y_tolerance=2) or "").split())
                assert name
                cx = x + 18.55
                points = {"top": (cx, y+5), "left": (cx-11, y+29), "right": (cx+11, y+29)}
                faces, boxes = {}, {}
                for face, (px, py) in points.items():
                    box = [round(px-1.5, 3), round(py-1.5, 3), round(px+1.5, 3), round(py+1.5, 3)]
                    crop = render.crop(tuple(round(value*3) for value in box))
                    rgb = [round(median(crop.getchannel(channel).getdata())) for channel in range(3)]
                    faces[face] = "#" + "".join(f"{value:02x}" for value in rgb)
                    boxes[face] = box
                paint = {"id": "speedpaint-2-" + re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"),
                         "companyId": "army-painter", "rangeId": "speedpaint-2", "name": name,
                         "secondaryName": secondary or None, "productCode": None,
                         "subtype": "Medium" if name == "Speedpaint Medium" else "Metallic" if column == 4 and row >= 7 else "Contrast / speedpaint",
                         "colorHex": faces["top"], "colorFaces": faces, "approximate": True,
                         "sourceId": "army-painter-speedpaint-practical", "page": 1,
                         "sampleBbox": boxes["top"], "faceSampleBboxes": boxes,
                         "cubeBbox": [round(x, 3), round(y, 3), round(x+37.1, 3), round(y+40.56, 3)]}
                paints.append(paint)
                sx, sy = column*300, row*84
                cube = render.crop(tuple(round(v*3) for v in paint["cubeBbox"])).resize((55, 60))
                review.paste(cube, (sx, sy))
                for index, face in enumerate(("top", "left", "right")):
                    draw.rectangle((sx+60+index*27, sy, sx+85+index*27, sy+22), fill=faces[face])
                draw.text((sx+60, sy+26), name, fill="black")
                draw.text((sx+60, sy+40), secondary or "(no secondary name)", fill="#555555")
                draw.text((sx+60, sy+54), " ".join(faces.values()), fill="#555555")
    assert len(paints) == len({p["id"] for p in paints}) == 90
    assert sum(bool(p["secondaryName"]) for p in paints) == 79
    data = {"schemaVersion": 1,
            "method": "PDFium 216dpi sRGB; per-channel median of 3x3pt top/left/right interior patches, away from cube lettering; approximate PDF colours, not measured paint",
            "sources": {"army-painter-speedpaint-practical": {"url": "https://cdn.shopify.com/s/files/1/0781/9850/5747/files/A3_Speedpaint_Practical_Naming_Chart.pdf?v=1719908068", "sha256": SHA256, "rangeId": "speedpaint-2"}},
            "paints": paints}
    (ROOT / "src/data/speedpaint-colors.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf-8", newline="\n")
    (ROOT / "tmp/pdfs").mkdir(parents=True, exist_ok=True)
    review.save(ROOT / "tmp/pdfs/speedpaint-colour-review.png")
    print("Extracted 90 entries, 79 secondary names and 270 face samples")


if __name__ == "__main__":
    main()
